"""Independent workspace protocol tests. All writes go to disposable SQLite files."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from app import workspace

DAY = "2026-12-07"
NEXT = "2026-12-08"
EARLY = "2026-11-30"


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.path = Path(temporary.name) / "research.sqlite3"

    def read(self, day=DAY, book="practice"):
        return workspace.read(book, self.path, day=day)

    def write(self, kind, record, *, day=DAY, version=0, key="test", book="practice"):
        return workspace.write(dict(book=book, day=day, version=version, id=key, kind=kind, record=record), self.path)

    def test_backfill_never_exposes_future_or_other_book(self):
        member = dict(kind="member", id="first", group="自选", day=DAY, saved=123, code="000158.SZ")
        initial = self.write("entries", member, key="first")
        self.assertEqual([member], initial["entries"])
        later = dict(member, day=NEXT, saved=124, id="next", archived=True)
        saved = self.write("entries", later, key="next", day=NEXT, version=initial["version"])
        self.assertEqual([member,later], saved["entries"])
        self.assertEqual([member], self.read()["entries"])
        self.assertFalse(self.read(EARLY)["entries"])
        self.assertFalse(self.read(NEXT, "personal")["entries"])
        note = dict(day=EARLY, reason="复核早期证据", end=EARLY)
        self.write("notes", note, day=EARLY, version=saved["version"])
        self.assertEqual(self.read()["notes"][0]["reason"], note["reason"])
        self.assertFalse(self.read(NEXT,"personal")["notes"])

    def test_idempotence_and_stale_tabs(self):
        note = dict(day=DAY, reason="窗口一")
        initial = self.write("notes",note)
        self.assertEqual(initial, self.write("notes",note))
        with self.assertRaises(workspace.Conflict):
            self.write("notes",dict(note,reason="窗口二"),key="different")
        with self.assertRaises(workspace.Conflict):
            self.write("notes",dict(note,reason="冲突"))
        self.assertEqual(initial, self.read())

    def test_migration_is_atomic_idempotent_and_keeps_exact_duplicates(self):
        note = dict(day=DAY,reason="重复观察")
        older = dict(kind="member",group="行业",sectorId="801010",day=EARLY,saved=1,id="a")
        future = dict(older,kind="event",day=NEXT,published=DAY,saved=2,id="b",source="公告",note="晚录")
        old = dict(notes=[note,note], entries=[older,future], filters=[dict(name="旧组合",filters=["缩量"])])
        with self.assertRaises(ValueError):
            self.write("import",dict(old,entries=[dict(future,published="2026-12-09")]))
        self.assertEqual(self.read()["version"],0)
        stored = self.write("import",old)
        self.assertEqual(stored, self.write("import",old))
        self.assertEqual(len(stored["notes"]),2)
        self.assertEqual(stored["entries"],[older])
        self.assertEqual(self.read(NEXT)["entries"],[older,future])
        self.assertEqual(self.read(EARLY)["filters"][0]["name"],"旧组合")
        removed = self.write("remove",dict(target=stored["filters"][0]["id"]),version=stored["version"])
        self.assertEqual(removed,self.write("import",old))
        self.assertFalse(self.read()["filters"])
        self.assertTrue(self.read(EARLY)["filters"])

    def test_presets_follow_day_and_book(self):
        initial = self.write("filters",dict(name="区间",filters=["白>黄"]))
        self.assertEqual(self.read()["filters"][0]["name"],"区间")
        self.assertFalse(self.read(EARLY)["filters"])
        self.assertFalse(self.read(book="personal")["filters"])
        with self.assertRaises(workspace.Conflict):
            self.write("remove",dict(target="test"),book="personal")
        self.write("remove",dict(target="test"),key="remove",day=NEXT,version=initial["version"])
        self.assertEqual(self.read()["filters"][0]["name"],"区间")
        self.assertFalse(self.read(NEXT)["filters"])

    def test_invalid_day_book_or_future_evidence(self):
        for day in ["2026-02-29", "20261201", "", None]:
            with self.assertRaises(ValueError): self.read(day)
        with self.assertRaises(ValueError): self.read(book="real")
        with self.assertRaises(ValueError): self.write("notes",dict(day=DAY,reason="错误",end=NEXT))
        with self.assertRaises(ValueError): self.write("entries",dict(day=DAY,kind="group",id="other",saved=1,group="空"))
        self.assertEqual(self.read()["version"],0)

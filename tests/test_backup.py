"""Backup and restore exercise only temporary records."""
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from app import backup


class BackupTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.dest = self.root / "restored"
        self.paths = [self.root / name for name in backup.NAMES]

    def populate(self, count):
        for i, path in enumerate(self.paths[:count]):
            db = sqlite3.connect(path)
            self.addCleanup(db.close)
            db.execute("PRAGMA journal_mode=WAL")
            db.execute("CREATE TABLE demo(n INTEGER)")
            db.execute("INSERT INTO demo VALUES (?)", (i,))
            db.commit()
            self.assertTrue(Path(str(path) + "-wal").exists())

    def snapshot(self, count):
        self.populate(count)
        receipt = backup.create(*self.paths)
        self.assertEqual(receipt["files"], count)
        return self.root / "backups" / receipt["id"]

    def test_committed_wal_snapshots_are_portable_and_private(self):
        (self.root / "ignore.key").touch()
        folder = self.snapshot(3)
        self.assertEqual({p.name for p in folder.iterdir()}, set(backup.NAMES) | {"manifest.json"})
        self.assertEqual(folder.stat().st_mode & 0o077, 0)
        self.assertEqual(list(backup.check(folder)), list(backup.NAMES))
        self.assertEqual(backup.restore(folder, self.dest), 3)
        for index, name in enumerate(backup.NAMES):
            target = self.dest / name
            self.assertEqual(target.stat().st_mode & 0o077, 0)
            with backup._readonly(target) as db:
                self.assertEqual(db.execute("SELECT n FROM demo").fetchone(), (index,))
        with self.assertRaises(ValueError):
            backup.restore(folder, self.dest)
        self.assertNotEqual(backup.create(*self.paths)["id"], folder.name)

    def test_tampered_or_unlisted_path_writes_nothing(self):
        folder = self.snapshot(2)
        (folder / backup.NAMES[1]).write_bytes(b"bad")
        with self.assertRaises(ValueError):
            backup.restore(folder, self.dest)
        self.assertFalse(self.dest.exists())
        manifest = folder / "manifest.json"
        manifest.write_text(json.dumps({"format": 1, "files": {"../outside": "x"}}))
        with self.assertRaises(ValueError):
            backup.check(folder)

    def test_partial_manifest_and_external_wal_abort_restore(self):
        folder = self.snapshot(3)
        manifest = folder / "manifest.json"
        full = manifest.read_bytes()
        info = json.loads(full)
        del info["files"][backup.NAMES[2]]
        manifest.write_text(json.dumps(info))
        with self.assertRaisesRegex(ValueError, "清单"):
            backup.restore(folder, self.dest)
        manifest.write_bytes(full)
        (folder / "journal.sqlite3-wal").touch()
        with self.assertRaisesRegex(ValueError, "临时文件"):
            backup.restore(folder, self.dest)
        self.assertFalse(self.dest.exists())

    def test_no_sources_or_invalid_sources_are_not_reported_as_saved(self):
        with self.assertRaises(ValueError):
            backup.create(*self.paths)
        self.populate(1)
        self.paths[1].write_bytes(b"not sqlite")
        with self.assertRaises(sqlite3.Error):
            backup.create(*self.paths)
        self.assertFalse(list((self.root / "backups").glob("*")))
        self.paths[2].symlink_to(self.paths[0])
        with self.assertRaises(ValueError):
            backup.create(*self.paths)

    def test_empty_source_never_becomes_a_valid_empty_snapshot(self):
        self.populate(1)
        self.paths[1].touch()
        with self.assertRaisesRegex(ValueError, "为空"):
            backup.create(*self.paths)
        self.assertFalse((self.root / "backups").exists())

    def test_directory_or_missing_database_with_wal_is_not_ignored(self):
        self.populate(1)
        self.paths[2].mkdir()
        with self.assertRaisesRegex(ValueError, "普通文件"):
            backup.create(*self.paths)
        self.paths[2].rmdir()
        Path(str(self.paths[2]) + "-wal").touch()
        with self.assertRaisesRegex(ValueError, "临时文件"):
            backup.create(*self.paths)
        self.assertFalse((self.root / "backups").exists())

    def test_partial_snapshot_does_not_merge_with_existing_record_sets(self):
        folder = self.snapshot(1)
        self.dest.mkdir()
        (self.dest / "journal.sqlite3-shm").touch()
        with self.assertRaises(ValueError):
            backup.restore(folder, self.dest)
        self.assertFalse((self.dest / backup.NAMES[0]).exists())
        with self.assertRaises(ValueError):
            backup.create(*self.paths[:2], self.dest / "other")

    def test_interrupted_restore_unwinds_new_files(self):
        folder = self.snapshot(3)
        original = backup.os.link
        def fail_second(src, dest):
            if dest.name == backup.NAMES[1]:
                raise OSError("disk full")
            original(src, dest)
        with patch.object(backup.os, "link", side_effect=fail_second), self.assertRaises(OSError):
            backup.restore(folder, self.dest)
        self.assertFalse(list(self.dest.iterdir()))

import sqlite3
import unittest
from contextlib import contextmanager
from datetime import date, timedelta
from unittest.mock import patch

from app import rotation


class RotationTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE sector(id TEXT PRIMARY KEY,name TEXT,level TEXT);
            CREATE TABLE series(id TEXT, day TEXT, a REAL, b REAL, PRIMARY KEY(id,day));
            INSERT INTO sector VALUES ('a','甲','L2'),('b','乙','L2'),('c','丙','L2'),('d','丁','L2'),
                                      ('z','上级','L1');
        """)
        dates = [date(2026, 5, 5) + timedelta(days=i) for i in range(24)]
        self.days = [d.isoformat() for d in dates if d.weekday()<5]
        self.compact = [d.replace("-","") for d in self.days]
        for i, day in enumerate(self.compact):
            for sid, value in (("ALL",100+i), ("a",30+i), ("b",20+i), ("c",20+i), ("z",99)):
                self.db.execute("INSERT INTO series VALUES(?,?,?,?)",(sid,day,value,100 if sid!="c" else None))
        self.db.commit()

        @contextmanager
        def read():
            try:
                yield self.db
            finally:
                self.db.rollback()

        for target, value in (("review.reader", read), ("current", lambda: self.compact[-2]+"-01234567"),
                              ("pi_window.floor", lambda: None)):
            mock = patch("app.rotation."+target,value)
            mock.start()
            self.addCleanup(mock.stop)
        rotation._panel.cache_clear()
        self.addCleanup(rotation._panel.cache_clear)

    def test_common_dates_denominators_ties_and_excess(self):
        day = self.days[14]
        volume = rotation.panel(day)
        chips = rotation.panel(day,"chips")
        self.assertEqual(volume["days"], self.days[5:15])
        self.assertEqual(volume["days"], chips["days"])
        self.assertEqual(volume["counts"], [3]*10)
        self.assertEqual(chips["counts"], [2]*10)
        rows = {r["id"]:r for r in volume["rows"]}
        self.assertEqual(set(rows),set("abcd"))
        self.assertEqual(rows["a"]["rank"],3)
        self.assertEqual(rows["c"]["gain5"],0)
        self.assertEqual(rows["a"]["ranks"],[3]*10)
        self.assertAlmostEqual(rows["b"]["excess"][-1],100*(34/29-114/109),places=5)
        self.assertIsNone(rows["d"]["rank"])
        self.assertIsNone(rows["d"]["gain5"])
        self.assertEqual({r["rank"] for r in chips["rows"] if r["id"] in ("a","b")}, {1})

    def test_exact_five_session_gain_and_missing_interior(self):
        self.db.execute("UPDATE series SET a=300 WHERE id='a' AND day=?",(self.compact[14],))
        self.db.execute("UPDATE series SET a=NULL WHERE id='b' AND day=?",(self.compact[12],))
        self.db.commit()
        result = rotation.panel(self.days[14])
        rows = {r["id"]:r for r in result["rows"]}
        self.assertEqual((rows["a"]["rank"],rows["a"]["gain5"]), (1,2))
        self.assertIsNone(rows["b"]["excess"][-1])
        self.assertIsNone(rows["b"]["gain5"])
        self.assertEqual(result["counts"][-1],2)

    def test_cutoff_and_warmup(self):
        self.assertEqual(rotation.panel(self.days[-1])["rows"],[])
        self.assertEqual(rotation.panel("2026-05-10")["rows"],[])
        result = rotation.panel(self.days[3])
        self.assertEqual(result["counts"],[0]*4)
        self.assertTrue(result["message"])
        first = rotation.panel(self.days[9])
        self.db.execute("UPDATE series SET a=999 WHERE day>?",(self.compact[9],))
        self.db.commit()
        rotation._panel.cache_clear()
        self.assertEqual(first,rotation.panel(self.days[9]))
        with self.assertRaises(ValueError):
            rotation.panel(self.days[9],"other")
        with self.assertRaises(ValueError):
            rotation.panel("2026-02-30")

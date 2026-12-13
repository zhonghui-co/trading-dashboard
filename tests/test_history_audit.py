import csv
import sqlite3
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from market_pipeline.history_audit import compare, inventory


class SuspensionEvidence(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        self.days = ["20261208","20261209","20261210","20261211"]
        with closing(sqlite3.connect(self.path/"stocks.sqlite")) as db, db:
            db.executescript("""
                CREATE TABLE schedule(day TEXT);
                CREATE TABLE quote(code TEXT, day TEXT);
                CREATE TABLE instrument(code TEXT, listed TEXT, delisted TEXT);
                CREATE TABLE daily_sync(day TEXT,quotes INTEGER,factors INTEGER);
                INSERT INTO instrument VALUES('A','20261208','20261211'),('B','20261209',NULL),('C','20261210','20261211');
                INSERT INTO quote VALUES('A','20261208'),('A','20261210'),('B','20261208'),('B','20261209'),('B','20261211');
                INSERT INTO daily_sync VALUES('20261208',2,1),('20261209',1,1),('20261210',1,1),('20261211',1,1);
            """)
            db.executemany("INSERT INTO schedule VALUES(?)", [(d,) for d in self.days])
        with closing(sqlite3.connect(self.path/"market.sqlite")) as db, db:
            db.executescript("""
                CREATE TABLE availability(day TEXT, flow_status TEXT);
                CREATE TABLE quote_coverage(day TEXT, expected INTEGER,quoted INTEGER,suspended INTEGER,missing INTEGER,status TEXT);
                INSERT INTO quote_coverage VALUES('20261208',1,2,0,0,'limited'),('20261209',2,1,1,0,'verified'),
                 ('20261210',3,1,1,1,'limited'),('20261211',1,1,0,0,'verified');
            """)
            db.executemany("INSERT INTO availability VALUES(?,'ok')", [(d,) for d in self.days])

    def test_no_lookahead_or_forward_filling_and_keep_delistings(self):
        result = compare(self.path,self.days,{"A":{"20261209","20261211"},"C":{"20261210"}},self.path)
        self.assertEqual(result["suspensions"],2)
        self.assertEqual(result["unresolved"],1)
        self.assertEqual(result["last_unresolved"],"20261210")
        self.assertEqual(result["outside_listing"],1)
        self.assertEqual(result["last_missing_factor"],"20261208")
        self.assertEqual(result["coverage_discrepancies"],0)
        with (self.path/"security-days.csv").open(encoding="utf-8-sig") as f:
            self.assertEqual(list(csv.reader(f))[1:],[
                ["A","20261209","full_day_suspension"],["B","20261210","unresolved"],
                ["B","20261208","outside_listing"],["C","20261210","full_day_suspension"]])

    def test_day_mismatch_fails_before_report(self):
        with self.assertRaisesRegex(ValueError,"交易日"):
            compare(self.path,self.days[1:],{},self.path)

    def test_quotes_with_halt_evidence_are_flagged_separately(self):
        result = compare(self.path,self.days,{"A":{"20261208","20261209"}},self.path)
        self.assertEqual(result["quote_and_suspension"],1)
        self.assertEqual(result["last_halt_conflict"],"20261208")
        self.assertEqual((result["quotes"],result["suspensions"]),(5,1))
        with (self.path/"security-days.csv").open(encoding="utf-8-sig") as f:
            self.assertIn(["A","20261208","quote_and_suspension"],list(csv.reader(f)))

    def test_do_not_trust_only_previous_coverage_status(self):
        result = compare(self.path,self.days,{},self.path)
        self.assertEqual((result["coverage_discrepancies"],result["unresolved"]),(2,3))

    def test_field_counts_distinguish_precoverage_and_same_day_gaps(self):
        days = ["20060104","20261210","20261211"]
        with closing(sqlite3.connect(self.path/"market.sqlite")) as db, db:
            db.executescript("""
                CREATE TABLE sector(id,level);
                INSERT INTO sector VALUES('801010.SI','L1');
                CREATE TABLE bar(day,o,h,l,c,vol,prev,factor,cap,free,flow,up,down);
            """)
            db.executemany("INSERT INTO bar VALUES(?,1,1,1,1,1,1,1,1,1,NULL,NULL,NULL)", [(d,) for d in days])
        with closing(sqlite3.connect(self.path/"stocks.sqlite")) as db, db:
            db.execute("DROP TABLE quote")
            db.execute("CREATE TABLE quote(day,o,h,l,c,vol,prev,factor,cap,amount)")
            db.executemany("INSERT INTO quote VALUES(?,1,1,1,1,1,1,1,1,0)", [(d,) for d in days])
        with closing(sqlite3.connect(self.path/"benchmarks.sqlite")) as db, db:
            db.execute("CREATE TABLE price(day,code,close)")
            db.executemany("INSERT INTO price VALUES(?,'000300.SH',2)", [(d,) for d in days])
            db.execute("INSERT INTO price VALUES('20261210','801010.SI',1)")
        result = inventory(self.path,days,self.path)
        self.assertEqual(result["nullsInRange"]["flow"],2)
        self.assertEqual(result["nullsInRange"]["amount"],0)
        self.assertEqual(result["nullsInRange"]["up"],2)
        self.assertEqual(result["benchmarkGaps"],1)
        self.assertEqual(result["lastBenchmarkGap"],days[-1])

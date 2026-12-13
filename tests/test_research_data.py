import gzip
import json
import sqlite3
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from market_pipeline import research, storage


class ResearchData(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.version = "20261211-01234567"
        self.folder = self.home/"audits"/self.version
        self.root = self.home/"releases"/self.version
        self.db = self.root/"state/tushare"
        for p in (self.folder,self.db):
            p.mkdir(parents=True)
        for mock in (patch.object(research,"home",return_value=self.home),
                     patch.object(research,"release_root",return_value=self.root)):
            mock.start()
            self.addCleanup(mock.stop)
        (self.root/"manifest.json").write_text("{}")
        flags = self.folder/"security-days.csv"
        flags.write_text("code,trade_date,status\nA,20261210,unresolved\nA,20261211,quote_and_suspension\n")
        storage.atomic(self.folder/"summary.json",dict(version=self.version,last="20261211",
                       files={flags.name:storage.digest(flags)}))
        self.extra = self.folder/"turnover-supplement.csv"
        f = self.home/"sources/life-20261211/daily_basic-20261211.json.gz"
        f.parent.mkdir(parents=True)
        f.write_bytes(gzip.compress(json.dumps([dict(ts_code="A",trade_date="20261211",
                         turnover_rate_f=0.5,free_share=20)]).encode()))
        self.extra.write_text("code,trade_date,turnover_rate_f,source_code,source_file\nA,20261211,0.5,A,"+f.name+"\n")
        with closing(sqlite3.connect(self.db/"market.sqlite")) as db, db:
            db.executescript("""
                CREATE TABLE bar(code,day,vol,free,flow,up,down);
                INSERT INTO bar VALUES('A','20261211',10,20,1,2,1);
                CREATE TABLE turnover(code,day,rate);
            """)
        with closing(sqlite3.connect(self.db/"stocks.sqlite")) as db, db:
            db.executescript("""
                CREATE TABLE quote(code,day,o,h,l,c,prev,vol,amount,factor,cap);
                INSERT INTO quote VALUES('A','20261211',1,2,1,2,1,10,10,1,100);
            """)
        (self.db/"benchmarks.sqlite").touch()

    def test_preserves_originals_and_exposes_nonquotes_outside_daily(self):
        self.assertEqual(research.build(self.version),1)
        with research.connect(self.version) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM exceptions").fetchone(),(2,))
            self.assertEqual(db.execute("SELECT turnover_rate_f,turnover_source,audit_flag FROM daily").fetchall(),
                             [(0.5,"supplement","quote_and_suspension")])
            self.assertEqual(db.execute("SELECT count(*) FROM market.turnover").fetchone(),(0,))
            with self.assertRaises(sqlite3.OperationalError):
                db.execute("INSERT INTO market.turnover VALUES('A','20261211',1)")
        (self.root/"manifest.json").write_text('{"changed":true}')
        with self.assertRaisesRegex(ValueError,"版本不符"), research.connect(self.version):
            pass

    def test_reject_mismatched_supplement_and_overwrite(self):
        original = self.extra.read_text()
        self.extra.write_text(original.replace("0.5","0.6"))
        with self.assertRaisesRegex(ValueError,"原件不符"):
            research.build(self.version)
        self.extra.write_text(original)
        with closing(sqlite3.connect(self.db/"market.sqlite")) as db, db:
            db.execute("INSERT INTO turnover VALUES('A','20261211',0.4)")
        with self.assertRaisesRegex(ValueError,"原件不符"):
            research.build(self.version)

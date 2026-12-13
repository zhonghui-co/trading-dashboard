"""Offline tests of primary industry prices and their publisher checks."""
import gzip
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from market_pipeline import issuer, storage


DAYS = ["20261210", "20261211"]
SYMBOLS = {"801010.SI", "801030.SI"}


def row(day, code, price="1234.56"):
    return dict(swindexcode=code[:6], bargaindate=storage.iso(day), closeindex=price)


def feed(endpoint, params):
    if endpoint == issuer.TREND:
        data = [row(day, params["swindexcode"]) for day in DAYS]
    else:
        examples = [row(day, code) for day in DAYS for code in SYMBOLS]
        for item in examples:
            item["bargaindate"] += "T08:00:00+08:00"
        data = {"count": len(examples), "results": examples}
    return json.dumps({"code":"200","data":data}).encode()


class PublisherTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        setting = patch.dict(os.environ, {"TRADING_MARKET_HOME":tmp.name})
        setting.start()
        self.addCleanup(setting.stop)

    def test_pair_commits_only_exact_code_date_and_price(self):
        rows, proof = issuer.batch(DAYS, SYMBOLS, getter=feed, root=self.folder)
        self.assertEqual(rows, [(d, s, 1234.56) for d in DAYS for s in sorted(SYMBOLS)])
        receipt = json.loads((self.folder / "checks" / (proof+".json")).read_text())
        self.assertEqual(receipt["count"], 4)
        self.assertEqual(len(receipt["sha256"]), 3)
        for sha in receipt["sha256"]:
            data = (self.folder/"responses"/(sha+".json.gz")).read_bytes()
            self.assertEqual(hashlib.sha256(gzip.decompress(data)).hexdigest(), sha)

    def test_disagreement_missing_or_another_index_cannot_complete_a_day(self):
        for wrong in ("1234.57", None, "wrong_code", "wrong_day"):
            def changed(endpoint, params):
                answer = json.loads(feed(endpoint, params))
                if endpoint == issuer.TREND:
                    value = answer["data"][0]
                    if wrong == "wrong_day":
                        value["bargaindate"] = "2026-12-09"
                    elif wrong == "wrong_code":
                        value["swindexcode"] = "801999"
                    else:
                        value["closeindex"] = wrong
                return json.dumps(answer).encode()
            with self.subTest(wrong=wrong), self.assertRaises(ValueError):
                issuer.batch(DAYS, SYMBOLS, getter=changed, root=self.folder)
            self.assertFalse((self.folder/"checks").exists())

    def test_partial_repeated_and_wrong_time_report_rejected(self):
        bad = json.loads(feed(issuer.REPORT, {}))["data"]
        for rows in (bad["results"][:-1], bad["results"][:1]*4,
                     [dict(item,bargaindate=item["bargaindate"][:-6]+"-04:00") for item in bad["results"]]):
            with self.assertRaises(ValueError):
                issuer.report(DAYS, SYMBOLS, lambda *a:dict(count=4,results=rows))
        for nonprice in (None,True,0,-1,"NaN","Infinity"):
            with self.assertRaises(ValueError):
                issuer.close_price(nonprice)

    def test_multiple_pages_and_duplicated_pages(self):
        codes = [str(801000+i)+".SI" for i in range(31)]
        rows = [row(day,code) for day in DAYS for code in codes]
        def report(_, params):
            offset = (params["page"]-1)*50
            return dict(count=len(rows),results=rows[offset:offset+50])
        self.assertEqual(len(issuer.report(DAYS,codes,report)),62)
        with self.assertRaises(ValueError):
            issuer.report(DAYS,codes,lambda *a:dict(count=len(rows),results=rows[:50]))

    def test_archive_hash_target_and_revision_protection(self):
        folder = self.folder / "sources"
        raw = json.dumps([[DAYS[0], "801010.SI", 1234.56]]).encode()
        sha = issuer.save_blob(folder,"temp",raw)
        actual = folder / (sha+".json.gz")
        (folder / "temp.json.gz").rename(actual)
        storage.atomic(folder/"benchmark-history.json",
                       dict(protocol=issuer.PROTOCOL,through=DAYS[0],sha256=sha,n=1))
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.execute("CREATE TABLE price(day TEXT,code TEXT,close REAL,PRIMARY KEY(day,code))")
        with self.assertRaises(ValueError):
            issuer.install_history(db,"20261209")
        self.assertEqual(issuer.install_history(db,DAYS[-1])["archive"],sha)
        with db:
            db.execute("UPDATE price SET close=1300")
        issuer.install_history(db,DAYS[-1])
        self.assertEqual(db.execute("SELECT close FROM price").fetchone()[0],1300)
        actual.write_bytes(b"broken")
        with self.assertRaises(ValueError):
            issuer.install_history(db,DAYS[-1])

    def test_new_history_cannot_drop_a_close_or_roll_back_the_receipt(self):
        folder = self.folder / "sources"
        def register(rows):
            sha = issuer.save_blob(folder,"new",json.dumps(rows).encode())
            (folder/"new.json.gz").rename(folder/(sha+".json.gz"))
            storage.atomic(folder/"benchmark-history.json",
                dict(protocol=issuer.PROTOCOL,through=rows[-1][0],sha256=sha,n=len(rows)))
            return sha
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.execute("CREATE TABLE price(day TEXT,code TEXT,close REAL,PRIMARY KEY(day,code))")
        before, after = [(d,"801010.SI",101.) for d in DAYS]
        first = register([before])
        issuer.install_history(db,DAYS[-1])
        register([after])
        with self.assertRaisesRegex(ValueError,"缺少原有"):
            issuer.install_history(db,DAYS[-1])
        self.assertEqual(db.execute("SELECT * FROM price").fetchall(),[before])
        self.assertEqual(db.execute("SELECT sha FROM issuer_history").fetchall(),[(first,)])
        latest = register([before,after])
        issuer.install_history(db,DAYS[-1])
        register([before])
        with self.assertRaisesRegex(ValueError,"回退"):
            issuer.install_history(db,DAYS[-1])
        self.assertEqual(db.execute("SELECT sha FROM issuer_history").fetchall(),[(latest,)])
        self.assertEqual(db.execute("SELECT count(*) FROM price").fetchone(),(2,))

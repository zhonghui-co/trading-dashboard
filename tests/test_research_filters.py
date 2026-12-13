import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from app import discovery
from app import riskbook


class CrossSection(unittest.TestCase):
    def test_quiet_requires_trend_and_a_known_relative_volume(self):
        row = dict(distWhitePct=-1, distYellowPct=2, volumeRatio=.5, signals=["DD"])
        self.assertTrue(discovery.stock_match("quiet", row))
        self.assertFalse(discovery.stock_match("entry", row))
        self.assertFalse(discovery.stock_match("quiet", {**row,"volumeRatio":None}))
        self.assertFalse(discovery.stock_match("quiet", {**row,"distYellowPct":-2}))

    def test_screen_counts_and_frozen_parameters(self):
        day = "2026-12-07"
        sectors = [dict(id="a",name="甲",volume={"excess5":2},chips={"excess5":1},
                        breadthPct=54,breadthChange5=4),
                   dict(id="b",name="乙",volume={"excess5":4},chips={"excess5":None},
                        breadthPct=70,breadthChange5=8)]
        board = dict(available=True,source="样本",market={},sectors=sectors)
        sample = dict(code="x",name="样本",sectorId="a",return5=1,signals=["B1"],volumeRatio=.3)
        universe = [sample,{**sample,"code":"y","signals":["DD"]},{**sample,"code":"z","sectorId":"b"}]
        discovery._research.cache_clear()
        self.addCleanup(discovery._research.cache_clear)
        with patch("app.opportunity.current",return_value="fixture"), patch("app.opportunity.board",return_value=board), \
                patch("app.opportunity.universe",return_value=universe), patch("app.rotation.panel",return_value={"rows":[]}):
            result = discovery.run(day,{})
            self.assertEqual([result[key] for key in ("totalSectors","matchedSectors","universe","inSectors","total")],[2,1,3,2,1])
            frozen = discovery.freeze(day,"x",{})
            self.assertEqual(frozen["row"]["code"],"x")
            self.assertEqual(frozen["conditions"], result["conditions"])
            with self.assertRaises(ValueError):
                discovery.freeze(day,"y",{})


class PortfolioMarks(unittest.TestCase):
    def test_split_missing_quote_and_unpublished_mark(self):
        case = dict(id="test",code="sample",name="样本",plan={"stop":8,"setup":"B1"},
                    position=dict(qty=100, sellableQty=100, remainingCost=1005, realizedPnl=15),
                    events=[{"type":"plan","day":"2026-12-01"},{"type":"buy","day":"2026-12-02"}])
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"prices"
            with closing(sqlite3.connect(path)) as db, db:
                db.execute("create table quote(code,day,c,factor)")
                db.executemany("insert into quote values ('sample',?,?,?)", [
                    ("20261201",10,1),("20261202",11,1),("20261204",6,2)])
            def view(day,through="2026-12-04"):
                return riskbook.build({"day":day,"cases":[case]},path,through)
            self.assertEqual(view("2026-12-02")["openRisk"],205)
            self.assertEqual(view("2026-12-02")["unrealizedPnl"],95)
            self.assertIsNone(view("2026-12-03")["marketValue"])
            split = view("2026-12-04")
            self.assertEqual(split["pendingBasis"],1)
            self.assertEqual(split["verifiedRealizedPnl"],0)
            self.assertIsNone(split["marketValue"])
            self.assertEqual(view("2026-12-04","2026-12-02")["holdings"][0]["priceDay"],"2026-12-02")

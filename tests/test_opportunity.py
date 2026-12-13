"""Small dated fixtures for market context, membership, screened stocks and frozen evidence."""
import json
import sqlite3
import unittest
from contextlib import contextmanager
from unittest.mock import patch

from app import opportunity as research


class ResearchViews(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript("""
            ATTACH DATABASE ':memory:' AS prices;
            CREATE TABLE prices.instrument (code,name,listed,delisted);
            CREATE TABLE prices.quote (code,day,factor,ac,c);
            CREATE TABLE prices.metric (code,day,j,flags,volume_ratio,basis,white,yellow);
            CREATE TABLE prices.info (key,value);
            CREATE TABLE bar (code,day,c,prev,flow);
            CREATE TABLE stock (code,name);
            CREATE TABLE sector (id,name,level);
            CREATE TABLE member (code,sector,begin,end);
            CREATE TABLE series (id,day,a,b);
            CREATE TABLE meta (key,value);
            CREATE TABLE availability (day,source);
            INSERT INTO prices.info VALUES ('master_verified','20260604');
            INSERT INTO sector VALUES ('801001.SI','设备','L2'),('801002.SI','软件','L2');
            INSERT INTO series VALUES
                ('ALL','20260601',100,100),('ALL','20260602',104,NULL),('ALL','20260603',108,101),
                ('ALL','20260604',90,90),('801001.SI','20260602',20,10),('801001.SI','20260603',22,12),
                ('801002.SI','20260602',40,21),('801002.SI','20260603',35,21);
            INSERT INTO stock VALUES ('600001.SH','新简称'),('600002.SH','乙'),('600003.SH','丙');
            INSERT INTO prices.instrument VALUES
                ('600001.SH','新简称','20260101',NULL),('600002.SH','乙','20260101',NULL),
                ('600003.SH','丙','20260603',NULL);
            INSERT INTO member VALUES ('600001.SH','801001.SI','20260101','20260604'),
                ('600001.SH','801002.SI','20260604','99999999'),('600002.SH','801002.SI','20260101','99999999'),
                ('600003.SH','801002.SI','20260603','99999999');
            INSERT INTO bar VALUES ('600001.SH','20260603',11,10,0),('600002.SH','20260603',9,10,NULL),
                ('600003.SH','20260603',12,8,NULL);
            INSERT INTO prices.quote VALUES ('600001.SH','20260603',1,11,11),('600002.SH','20260603',1,9,9),
                ('600003.SH','20260603',1,12,12);
            INSERT INTO prices.metric VALUES ('600001.SH','20260603',12,2,.25,'因子',10,8),
                ('600002.SH','20260603',6,2,.20,'因子',10,9),('600003.SH','20260603',NULL,NULL,NULL,NULL,NULL,NULL);
            INSERT INTO availability VALUES ('20260603','测试归档');
        """)
        names = {
            "600001.SH": [["20260101", "20260603", "甲"], ["20260604", "99999999", "新简称"]],
            "600002.SH": [["20260101", "99999999", "ST乙"]],
            "600003.SH": [["20260603", "99999999", "丙"]],
        }
        self.db.execute("INSERT INTO meta VALUES (?,?)", ("security_names", json.dumps(names)))
        self.db.commit()

        @contextmanager
        def reader():
            try:
                yield self.db
            finally:
                self.db.rollback()

        for cache in (research._calendar, research._snapshot):
            cache.cache_clear()
            self.addCleanup(cache.cache_clear)
        for target, setting in (("review.reader", reader), ("current", lambda: "20260603-deafcafe")):
            mock = patch("app.opportunity." + target, setting)
            mock.start()
            self.addCleanup(mock.stop)

    def test_publication_cutoff_and_missing_date(self):
        self.assertEqual(research.calendar()["days"], ["2026-06-01","2026-06-02","2026-06-03"])
        for day in ("2026-06-04", "2026-05-31"):
            self.assertFalse(research.board(day)["available"])
            self.assertFalse(research.candidates(day)["available"])
        with self.assertRaises(ValueError):
            research.board("2026-02-30")

    def test_environment_and_sector_coverage(self):
        data = research.board("2026-06-03")
        market = data["market"]
        self.assertEqual(market["volume"]["since"], "2026-06-03")
        self.assertEqual(market["volume"]["regime"], "多头")
        self.assertEqual(market["chips"]["regime"], "待确认")
        self.assertIsNone(market["chips"]["changePct"])
        self.assertEqual((market["members"], market["valid"], market["up"]), (3, 2, 1))
        first, second = data["sectors"]
        self.assertEqual((first["id"], first["activeChange"], first["flow"], first["flowCount"]), ("801001.SI", 2, 0, 1))
        self.assertEqual((second["up"], second["valid"], second["flowCount"]), (0,1,0))
        self.assertIsNone(second["flow"])

    def test_dated_names_members_and_discovery(self):
        row, = research.candidates("2026-06-03", sector="801001.SI", signal="B1")["rows"]
        self.assertEqual((row["name"], row["signals"]), ("甲", ["B1"]))
        self.assertFalse(research.candidates("2026-06-03", query="新简称")["rows"])
        self.assertFalse(research.candidates("2026-06-03", sector="801002.SI", signal="B1")["rows"])
        new, = research.candidates("2026-06-03", query="600003")["rows"]
        self.assertEqual(new["signals"], [])
        self.assertIsNone(new["changePct"])

    def test_horizons_use_exact_market_sessions_and_track_coverage(self):
        whole = [100.0] * 21
        whole[-1] = 102.0
        sector = [100.0] * 21
        sector[-6] = None
        sector[-1] = 105.0
        evidence = research._window(sector, whole)
        self.assertEqual((evidence["pct1"],evidence["excess1"],evidence["excess20"]),(5.0,3.0,3.0))
        self.assertIsNone(evidence["pct5"])
        self.assertIsNone(evidence["excess5"])
        self.assertEqual((evidence["upDays5"],evidence["beatDays5"],evidence["pairedDays5"]),(1,1,4))

    def test_price_return_and_distance_share_adjustment_basis(self):
        self.assertEqual(research._price_return(11,2,None,(20,1,None)),10.0)
        self.assertIsNone(research._price_return(11,None,None,(20,1,None)))
        row, = research.candidates("2026-06-03", signal="B1", sort="momentum")["rows"]
        self.assertEqual((row["distWhitePct"],row["distYellowPct"]),(10.0,37.5))
        self.assertEqual(len(research.universe("2026-06-03")),2)

    def test_single_stock_ema_replay_uses_only_past_records_and_actual_sessions(self):
        days = [str(i) for i in range(32)]
        records = [(d, 10, 1e6, 1e6, 1) for d in days[:30]]
        records.append((days[31], 10, 1e6, 1e6, 1))
        values = research._activity_values(records, days)
        self.assertEqual(values[0], (10, None))
        self.assertIsNone(values[28][1])
        self.assertAlmostEqual(values[29][1],10.0)
        self.assertEqual(values[30], (None,None))
        self.assertAlmostEqual(values[31][1],10.0)

    def test_freeze_requires_dated_quote_and_keeps_market_sector_stock(self):
        with self.assertRaises(ValueError):
            research.freeze("2026-06-04", "600001.SH")
        with self.assertRaises(ValueError):
            research.freeze("2026-06-03", "600002.SH")  # ST乙 on the review day.
        with patch.object(research, "detail", return_value={"bars":[{"day":"2026-06-03","c":11}],"priceBasis":"前复权","activity":{},"version":"20260603-deafcafe"}):
            record = research.freeze("2026-06-03", "600001.SH")
        self.assertEqual(record["version"], "20260603-deafcafe")
        self.assertEqual(record["stock"]["bar"]["c"], 11)
        self.assertEqual(record["sector"]["name"], "设备")
        self.assertEqual(record["market"]["volume"]["close"],108)


if __name__ == "__main__":
    unittest.main()

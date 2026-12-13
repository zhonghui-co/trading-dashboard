"""Terminal regressions against packaged market candles and isolated stock histories."""
from contextlib import contextmanager
from datetime import date, timedelta
import json
import sqlite3
import unittest
from unittest.mock import patch

from app import terminal_api, terminal_data as terminal

DAY = "2025-06-24"
SEMI = "801081.SI"
VERSION = "20250625-deadbeef"


def sector(case, sid=SEMI):
    return next(s for s in case["sectors"] if s["id"] == sid)


@patch.object(terminal, "current", return_value=None)
class MarketArchive(unittest.TestCase):
    def test_legacy_candles_and_regime_confirmation(self, _):
        case = terminal.snapshot(DAY, 3)
        self.assertEqual(case["days"], ["2025-06-20", "2025-06-23", DAY])
        self.assertEqual(len(case["sectors"]), 125)
        self.assertEqual(case["market"]["volume"][-1], [12249.26, 12652.51, 12131.48, 12462.69])
        self.assertEqual(case["market"]["volumeWhite"][-1], 12084.62)
        self.assertEqual([r[3] for r in sector(case)["volume"]], [477.5, 504.55, 539.91])
        self.assertEqual(case["market"]["regime"], {"volume": "空", "chips": "空"})
        self.assertEqual(case["market"]["since"]["volume"], "2025-05-16")
        self.assertFalse(case["flow"])
        nxt = terminal.snapshot("2025-06-25", 2)
        self.assertEqual(nxt["market"]["regime"], {"volume": "多", "chips": "多"})
        self.assertEqual(nxt["market"]["regimes"]["chips"], ["空", "多"])
        self.assertEqual(nxt["market"]["marks"]["chips"], [dict(day="2025-06-25", type="多")])

    def test_partial_close_never_carries_a_stock_or_later_flow(self, _):
        data = terminal.snapshot("2026-12-08")
        self.assertTrue(data["partial"])
        self.assertIsNone(data["versions"]["stocks"])
        self.assertEqual(len(data["flow"]), 125)
        item = data["flow"][1]
        self.assertEqual((item["id"], item["rank"], item["mf"], item["mf_5d"], item["active"]),
                         ("801102.SI", 2, 32.77, -171.42, -10.48))
        self.assertEqual(data["flowSummary"]["all_mf"], 378.01)
        self.assertEqual(data["flowSummary"]["gross_mf"], 489.47)
        self.assertIsNone(sector(data)["flowCount"])
        self.assertIsNone(sector(data)["b1"])
        self.assertEqual(sector(data)["signalCounts"], dict.fromkeys(("B1", "B2", "单针", "首砖")))
        self.assertEqual(sector(data)["signalValid"], sector(data)["signalCounts"])
        self.assertFalse(terminal.trends("2026-12-08")["sectors"])
        self.assertEqual(sector(data)["stocks"], [])
        self.assertFalse(terminal.charts("2026-12-08", ["600001.SH"]))
        self.assertFalse(terminal.interval("2026-12-08", DAY, "2026-12-07")["stocks"])
        self.assertFalse(terminal.snapshot("2026-12-07")["flow"])

    def test_year_boundary_and_late_inception(self, _):
        first = terminal.snapshot("2010-01-04")
        self.assertEqual(first["market"]["chips"], [None])
        self.assertIsNone(first["market"]["regime"]["volume"])
        self.assertEqual(sector(first)["chipsWhite"], [None])
        new_year = terminal.snapshot("2026-01-05", 250)
        self.assertEqual(len(new_year["days"]), 250)
        self.assertTrue(new_year["days"][-2].startswith("2025"))
        self.assertTrue(all(sector(new_year)["volume"][-2:]))

    def test_legacy_history_stitches_without_duplicates_and_stops_at_inception(self, _):
        before = "2024-02-29"
        page = terminal_api.get("/terminal/api/history", {"day": [DAY], "before": [before], "feed": ["v6"]})
        self.assertEqual((page["feed"], page["day"], page["version"]), ("v6", DAY, None))
        self.assertEqual((page["days"][0], page["days"][-1]), ("2023-02-28", "2024-02-28"))
        self.assertEqual(len(page["sectors"]), 125)
        tail = terminal.snapshot(DAY, 750)
        lo, hi = (tail["days"].index(d) for d in ("2023-02-28", before))
        self.assertEqual(page["days"], tail["days"][lo:hi])
        for mode in ("volume", "chips"):
            self.assertEqual(page["market"]["regimes"][mode], tail["market"]["regimes"][mode][lo:hi])
            for key in (mode, mode+"White"):
                self.assertEqual(page["market"][key], tail["market"][key][lo:hi])
                self.assertEqual(sector(page)[key], sector(tail)[key][lo:hi])
        first = terminal.history(DAY, "2010-01-05")
        self.assertEqual(first["days"], ["2010-01-04"])
        self.assertEqual(first["market"]["chips"], [None])
        self.assertEqual(terminal.history(DAY, first["days"][0])["days"], [])
        for invalid in ("2025-06-25", "2025-06-22", "2025-02-29", ""):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                terminal.history(DAY, invalid)

    def test_reject_bad_input_before_querying_sql(self, _):
        for route in ("snapshot", "interval", "history", "flows", "strength", "trends"):
            for feed, level in (("v6", "L1"), ("native", "L3")):
                with self.subTest(route=route, feed=feed), self.assertRaisesRegex(ValueError, "申万"):
                    terminal_api.get("/terminal/api/" + route, dict(day=[DAY], feed=[feed], level=[level]))
        for day, length in [(DAY, 0), (DAY, True), (DAY, 1001), ("2025-06-22", 45), ("2025-02-29", 45)]:
            with self.assertRaises(ValueError):
                terminal.snapshot(day, length)
        for start, end in [("2025-06-23", "2025-06-25"), ("2025-06-23", "2025-06-20"),
                           ("2025-06-22", DAY)]:
            with self.assertRaises(ValueError):
                terminal.interval(DAY, start, end)
        for codes in [["600001.SH"] * 51, ["x"], None, []]:
            with self.assertRaises(ValueError):
                terminal.charts(DAY, codes)


class ConstituentHistory(unittest.TestCase):
    def setUp(self):
        db = self.db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.executescript("""
            ATTACH DATABASE ':memory:' AS prices;
            CREATE TABLE prices.instrument(code,name,listed,delisted);
            CREATE TABLE prices.info(key,value);
            CREATE TABLE prices.quote(code,day,o,h,l,c,vol,factor,ao,ah,al,ac);
            CREATE TABLE prices.metric(code,day,basis,white,yellow,j,volume_ratio,flags,k,d,dif,dea,hist);
            CREATE TABLE series(id,day);
            CREATE TABLE bar(code,day,c,prev,flow,factor,vol);
            CREATE TABLE stock(code,name);
            CREATE TABLE sector(id,name,level,parent);
            CREATE TABLE member(code,sector,begin,end);
            CREATE TABLE meta(key,value);
            INSERT INTO prices.info VALUES ('master_verified','20250625');
            INSERT INTO sector VALUES ('801081.SI','半导体','L2','801080.SI'),
                ('801080.SI','电子','L1',NULL),('801054.SI','小金属','L2',NULL);
            INSERT INTO stock VALUES ('600001.SH','新名'),('600002.SH','乙'),
                ('600003.SH','丙'),('600004.SH','停牌股');
            INSERT INTO prices.instrument SELECT code,name,'20230101',NULL FROM stock;
            UPDATE prices.instrument SET listed='20250624' WHERE code='600003.SH';
            INSERT INTO member SELECT code,'801081.SI','20240301','99999999' FROM stock;
            UPDATE member SET end='20250625' WHERE code='600001.SH';
            INSERT INTO member VALUES ('600001.SH','801054.SI','20250625','99999999');
            INSERT INTO prices.quote VALUES
                ('600001.SH','20250620',18,22,17,20,100,1,NULL,NULL,NULL,NULL),
                ('600001.SH','20250623',10,11,9,10,110,NULL,20,22,18,20),
                ('600001.SH','20250624',10,12,9,11,90,2,NULL,NULL,NULL,NULL),
                ('600001.SH','20250625',11,15,10,14,120,2,NULL,NULL,NULL,NULL),
                ('600002.SH','20250620',10,11,9,10,110,NULL,20,22,18,20),
                ('600002.SH','20250624',10,10,8,9,105,NULL,20,20,16,18),
                ('600003.SH','20250624',9,10,8,10,95,1,NULL,NULL,NULL,NULL);
            INSERT INTO bar VALUES ('600002.SH','20250624',9,10,-1,NULL,105),
                ('600003.SH','20250624',10,8,NULL,1,95),('600001.SH','20250625',14,11,10,2,120);
        """)
        names = {"600001.SH": [["20230101", "20250624", "甲"], ["20250625", "99999999", "新名"]],
                 "600002.SH": [["20230101", "99999999", "ST乙"]],
                 "600003.SH": [["20250624", "99999999", "丙"]]}
        db.execute("INSERT INTO meta VALUES ('security_names',?)", (json.dumps(names),))
        for d in ("11", "12", "13", "16", "17", "18", "19", "20", "23", "24", "25"):
            day = "202506" + d
            db.execute("INSERT INTO series VALUES ('ALL',?)", (day,))
            if "18" <= d <= "24":
                db.execute("INSERT INTO bar VALUES ('600001.SH',?,11,10,1,2,?)", (day, 90 if d == "24" else 110))
            for code, basis in [("600001.SH", "因子"), ("600002.SH", "归档")]:
                db.execute("INSERT INTO prices.metric VALUES (?,?,?,20,18,5,.8,2,40,50,2,1,2)",
                           (code, day, basis))
        db.commit()

        @contextmanager
        def reader():
            try:
                yield db
            finally:
                db.rollback()

        for cache in (terminal._members, terminal._prices, terminal._constituents, terminal._chart, terminal.distributions, terminal.sector_history):
            cache.cache_clear()
            self.addCleanup(cache.cache_clear)
        for obj, key, fn in [(terminal, "current", lambda: VERSION),
                             (terminal, "_calendar", lambda _: (DAY, "2025-06-25")),
                             (terminal.review, "reader", reader)]:
            work = patch.object(obj, key, fn)
            work.start()
            self.addCleanup(work.stop)

    def test_native_history_without_v6_or_today_membership(self):
        from app.terminal_api import freeze
        h = terminal.native
        db = self.db
        db.executescript("""
            ALTER TABLE series ADD COLUMN a;
            ALTER TABLE series ADD COLUMN b;
            CREATE TABLE candles(id, day, ao, ah, al, bo, bh, bl);
            CREATE TABLE quote_coverage(day, expected, quoted, suspended, missing, status);
            INSERT INTO quote_coverage VALUES('20250624',5,3,1,1,'limited');
            DELETE FROM series;
            INSERT INTO series VALUES ('ALL','20001229',100,NULL),('ALL','20250620',110,50),
              ('ALL','20250623',111,55),('ALL','20250624',112,54),('ALL','20250625',80,38);
            INSERT INTO series SELECT '801081.SI',day,a/2,b/2 FROM series WHERE day>'20001229';
            INSERT INTO candles SELECT id,day,a-1,a+1,a-2,b-1,b+1,b-2 FROM series;
            DELETE FROM member WHERE code='600002.SH';
        """)
        days=("2000-12-29","2025-06-20","2025-06-23",DAY,"2025-06-25")
        for cache in (h._regimes, h._seeds, h._year, h.sessions, h.sector_names):
            cache.cache_clear()
            self.addCleanup(cache.cache_clear)
        with patch.object(h,"_calendar",return_value=days), patch.object(terminal,"_calendar",return_value=days), \
                patch.object(terminal, "_index",side_effect=AssertionError("v6 must not be read")):
            self.assertEqual(terminal.calendar("native")["days"],list(days))
            case=terminal.snapshot(DAY,4,feed="native")
            self.assertEqual(case["market"]["volume"][-1],[111,113,110,112])
            self.assertEqual(case["market"]["regime"]["volume"],"多")
            self.assertIsNone(case["market"]["chips"][0])
            self.assertAlmostEqual(case["market"]["volumeWhite"][1],100+40/121)
            later=terminal.snapshot("2025-06-25",2,feed="native")
            self.assertEqual(later["market"]["regimes"]["volume"],["多","空"])
            self.assertEqual(case["market"]["volumeWhite"][-1],later["market"]["volumeWhite"][0])
            self.assertEqual(case["quoteCoverage"]["missing"],1)
            self.assertEqual(sector(case,h.UNCLASSIFIED)["stocks"][0]["code"],"600002.SH")
            self.assertEqual(len(case["sectors"]),2)
            prices=terminal.interval(DAY,"2025-06-20",DAY,feed="native")
            self.assertEqual(prices["stocks"]["600002.SH"],-10)
            self.assertNotIn(h.UNCLASSIFIED,prices["sectors"])
            chart=terminal.charts(DAY,["600001.SH"],4,feed="native")
            self.assertIsNone(chart["600001.SH"]["bars"][0])
            frozen=freeze(DAY,"600001.SH",dict(mode="volume",start="2025-06-20",end=DAY,
                          sectorId=SEMI,feed="native"),VERSION)
            self.assertEqual(frozen["feed"],"native")
            self.assertAlmostEqual(frozen["marketActivity"],1.8182)
            with self.assertRaises(ValueError):
                terminal.snapshot("2025-06-26",feed="native")
            with self.assertRaises(ValueError):
                terminal.calendar("unsupported")

    def test_distribution_distinguishes_individual_warmups_from_zero(self):
        self.db.executescript("""
            ALTER TABLE prices.metric ADD COLUMN short;
            ALTER TABLE prices.metric ADD COLUMN long;
            ALTER TABLE prices.metric ADD COLUMN brick;
            UPDATE prices.metric SET flags=0, short=80, long=50, brick=20;
            UPDATE prices.metric SET brick=NULL WHERE day='20250620';
        """)
        def counts():
            terminal._constituents.cache_clear()
            row = terminal._constituents(VERSION, "20250624")[0][SEMI]
            return row["signalCounts"], row["signalValid"]

        self.assertEqual(counts(), ({"B1":0, "B2":None, "单针":0, "首砖":None},
                                    {"B1":1, "B2":0, "单针":1, "首砖":0}))
        self.db.executescript("""
            INSERT INTO prices.metric(code,day,basis,white,yellow,j,flags)
              VALUES('600001.SH','20250610','因子',20,18,5,0);
            UPDATE prices.metric SET brick=20, long=NULL;
        """)
        self.assertEqual(counts(), ({"B1":0, "B2":0, "单针":None, "首砖":0},
                                    {"B1":1, "B2":1, "单针":0, "首砖":1}))

    def test_stock_total_market_cap_uses_unrounded_review_day_yi(self):
        self.db.executescript("""
            ALTER TABLE bar ADD COLUMN cap REAL;
            UPDATE bar SET cap=250 WHERE day='20250625';
            UPDATE bar SET cap=100 WHERE code='600001.SH' AND day='20250624';
            UPDATE bar SET cap=99.9999 WHERE code='600002.SH';
            UPDATE bar SET cap=0 WHERE code='600003.SH';
        """)
        data = terminal.snapshot(DAY)
        self.assertEqual([x["cap"] for x in sector(data)["stocks"]], [100, 99.9999, None])
        self.assertEqual(sector(terminal.snapshot("2025-06-25"), "801054.SI")["stocks"][0]["cap"], 250)
        self.assertIsNone(terminal._constituents(VERSION, "20250623")[0][SEMI]["stocks"][0]["cap"])

    def test_trends_keep_twenty_sessions_and_prior_endpoint_with_dated_membership(self):
        # 600001 moves on the review day. A suspended member keeps the old
        # sector visible in the current list, but is never a daily observation.
        self.db.executescript("""
            UPDATE member SET begin='20250624' WHERE code='600001.SH' AND sector='801081.SI';
            INSERT INTO member VALUES ('600001.SH','801054.SI','20240301','20250624');
            UPDATE member SET sector='801054.SI' WHERE code='600004.SH';
            UPDATE prices.metric SET white=17 WHERE day='20250623';
            UPDATE prices.metric SET yellow=NULL WHERE day='20250620';
        """)
        anchor = date.fromisoformat(DAY)
        dates = [anchor - timedelta(days=i) for i in range(40)]
        days = [d.strftime("%Y%m%d") for d in dates if d.weekday()<5][:22][::-1]
        h = terminal.native
        sid = "801054.SI"
        query = dict(day=[DAY], feed=["native"], level=["L2"], version=[VERSION])
        with patch.object(h, "sessions", return_value=tuple(days+["20250625"])), \
             patch.object(h, "sector_names", return_value={sid:"小金属", SEMI:"半导体"}):
            result = terminal_api.get("/terminal/api/trends", query)
            self.assertEqual((result["day"], result["feed"], result["level"], result["version"]),
                             (DAY, "native", "L2", VERSION))
            self.assertEqual(result["days"], list(map(terminal._iso, days[-21:])))
            before = result["sectors"][sid]
            self.assertEqual([p["day"] for p in before], result["days"])
            self.assertEqual([(p["trend"],p["trendValid"]) for p in before[-3:]],
                             [(0,0),(0,1),(None,None)])
            self.assertIsNone(result["sectors"][SEMI][-2]["trendValid"])
            self.assertEqual(result["sectors"][SEMI][-1], dict(day=DAY,trend=2,trendValid=2))
            misses = terminal.distributions.cache_info().misses
            self.assertEqual(terminal_api.get("/terminal/api/trends", query), result)
            self.assertEqual(terminal.distributions.cache_info().misses, misses)
            with self.assertRaisesRegex(ValueError, "版本"):
                terminal_api.get("/terminal/api/trends", dict(query, version=["stale"]))

    def test_native_levels_keep_distinct_candles_members_flows_and_comparisons(self):
        h, db, sid = terminal.native, self.db, "801080.SI"
        db.executescript("""
            ALTER TABLE series ADD COLUMN a;
            ALTER TABLE series ADD COLUMN b;
            UPDATE series SET a=100+CAST(substr(day,-2) AS INT), b=200;
            CREATE TABLE candles(id,day,ao,ah,al,bo,bh,bl);
            CREATE TABLE quote_coverage(day,expected,quoted,suspended,missing,status);
            INSERT INTO series SELECT '801080.SI',day,a-100,b*2 FROM series WHERE id='ALL';
            INSERT INTO series SELECT '801081.SI',day,a/2,b/2 FROM series WHERE id='ALL';
            INSERT INTO candles SELECT id,day,a-1,a+1,a-2,b-1,b+1,b-2 FROM series;
            INSERT INTO member SELECT code,'801080.SI','20250624','99999999' FROM stock
                WHERE code IN ('600001.SH','600002.SH');
            UPDATE member SET sector='801054.SI' WHERE code='600002.SH' AND sector='801081.SI';
            ALTER TABLE prices.metric ADD COLUMN brick;
            UPDATE prices.metric SET brick=1;
            UPDATE prices.metric SET flags=2+16+64 WHERE day='20250624' AND code='600001.SH';
            UPDATE prices.metric SET flags=2+8+16+64 WHERE day='20250624' AND code='600002.SH';
        """)
        days = [terminal._iso(d) for d, in db.execute("SELECT day FROM series WHERE id='ALL' ORDER BY day")]
        for cache in (h._regimes, h._seeds, h._year, h.sessions, h.sector_names):
            cache.cache_clear()
            self.addCleanup(cache.cache_clear)
        query = dict(day=[DAY], feed=["native"], version=[VERSION], level=["L1"])
        start, mid = "2025-06-20", "2025-06-23"

        def read(route, **args):
            return terminal_api.get("/terminal/api/" + route, dict(query, **{k:[v] for k,v in args.items()}))

        with patch.object(h, "_calendar", return_value=days), patch.object(terminal, "_calendar", return_value=days), \
             patch.object(terminal_api.market_access, "verified", return_value=True), \
             patch.object(terminal, "_index", side_effect=AssertionError("no v6 fallback")):
            snap = read("snapshot")
            l1 = sector(snap, sid)
            self.assertEqual((l1["name"], l1["l1"], l1["members"]), ("电子", "电子", 2))
            self.assertEqual(l1["volume"][-1], [23,25,22,24])
            self.assertEqual(l1["chips"][-1], [399,401,398,400])
            self.assertEqual(l1["signalCounts"], {"B1":1, "B2":1, "单针":1, "首砖":0})
            self.assertEqual(l1["signalValid"], {"B1":1, "B2":1, "单针":1, "首砖":1})
            self.assertEqual([x["signalReady"] for x in l1["stocks"]], [["B1","B2","单针","首砖"], []])
            self.assertEqual(sector(snap, h.UNCLASSIFIED)["signalCounts"], dict.fromkeys(l1["signalCounts"]))
            self.assertEqual([row.get("flow") for row in l1["recent"]], [None]*4+[0])
            trends = read("trends")
            self.assertEqual(trends["days"], days[:-1])
            self.assertEqual(trends["sectors"][sid][-1], dict(day=DAY,trend=2,trendValid=2))
            self.assertIsNone(trends["sectors"][sid][-2]["trendValid"])
            flows = read("flows", sector=sid, since=start)
            self.assertEqual(flows["flow"], [None, None, 0])
            page = read("history", before=DAY)
            for field in ("volume","chips","volumeWhite","chipsWhite"):
                self.assertEqual(sector(page,sid)[field], l1[field][:-1])
            window = read("interval", start=start, end=DAY)
            self.assertEqual(window["sectors"][sid], 0)
            scan = read("strength", start=start, end=DAY, pivot=mid)
            self.assertEqual(sector(scan, sid)["gain"], 20)
            self.assertEqual(scan["riskExcluded"], 1)
            view = dict(mode="volume", feed="native", level="L1", start=start, end=DAY,
                        sectorId=sid, segment=dict(pivot=mid, level="L1"))
            frozen = terminal_api.freeze(DAY, "600001.SH", view, VERSION)
            self.assertEqual((frozen["sectorActivity"], frozen["benchmark"]), (20, 0))
            self.assertEqual(frozen["segment"]["sectorLegs"], sector(scan, sid)["legs"])
            for result in (snap, flows, page, window, scan, frozen, frozen["segment"]):
                self.assertEqual(result["level"], "L1")
            with self.assertRaisesRegex(ValueError, "层级"):
                terminal_api.freeze(DAY, "600001.SH", dict(view, segment={"level":"L2"}), VERSION)
            with self.assertRaises(ValueError):
                read("flows", sector=SEMI)
            query.pop("level")
            l2 = read("snapshot")
            self.assertEqual(read("trends")["sectors"][SEMI][-1], dict(day=DAY,trend=1,trendValid=1))
            self.assertEqual((l2["level"], sector(l2)["l1"]), ("L2", "电子"))
            self.assertEqual(sector(l2)["volume"][-1], [61,63,60,62])
            self.assertEqual(read("interval", start=start, end=DAY)["sectors"][SEMI], 10)
            self.assertEqual(read("snapshot", level="L1"), snap)

    def test_native_annual_history_preserves_anchor_and_long_range_evidence(self):
        h, db, symbol = terminal.native, self.db, "600001.SH"
        db.executescript("""
            DELETE FROM series;
            ALTER TABLE series ADD COLUMN a;
            ALTER TABLE series ADD COLUMN b;
            CREATE TABLE candles(id, day, ao, ah, al, bo, bh, bl);
            CREATE TABLE quote_coverage(day, expected, quoted, suspended, missing, status);
            UPDATE prices.instrument SET listed='20200101' WHERE code='600001.SH';
            INSERT INTO prices.quote VALUES
              ('600001.SH','20210104',14,18,12,16,110,1,NULL,NULL,NULL,NULL),
              ('600001.SH','20220601',18,20,12,18,100,1,NULL,NULL,NULL,NULL),
              ('600001.SH','20230104',18,21,17,20,120,1,NULL,NULL,NULL,NULL);
        """)
        origin = date(2021, 1, 4)
        days = [origin+timedelta(days=i) for i in range((date.fromisoformat(DAY)-origin).days+1)]
        days = [d.isoformat() for d in days if d.weekday() < 5]
        db.executemany("INSERT INTO series VALUES ('ALL',?,?,?)",
                       [(d.replace("-", ""), 100+i, 300+i) for i, d in enumerate(days)])
        db.executescript("""
            INSERT INTO series SELECT '801081.SI',day,a-10,b FROM series;
            INSERT INTO candles SELECT id,day,a-1,a+1,a-2,b-1,b+1,b-2 FROM series;
        """)
        for cache in (h._regimes, h._seeds, h._year, h.sessions, h.sector_names):
            cache.cache_clear()
            self.addCleanup(cache.cache_clear)
        query = dict(day=[DAY], feed=["native"], version=[VERSION])
        with patch.object(h, "_calendar", return_value=days), patch.object(terminal, "_calendar", return_value=days), \
             patch.object(terminal_api.market_access, "verified", return_value=False), \
             patch.object(terminal, "_index", side_effect=AssertionError("no v6 fallback")):
            tail = terminal.snapshot(DAY, 250, feed="native")
            loaded = tail["days"]
            while loaded[0] != days[0]:
                page = terminal_api.get("/terminal/api/history", dict(query, before=[loaded[0]]))
                self.assertTrue(page["days"])
                self.assertLess(page["days"][-1], loaded[0])
                self.assertEqual([s["id"] for s in page["sectors"]], [s["id"] for s in tail["sectors"]])
                self.assertNotIn("stocks", sector(page))
                self.assertEqual(len(page["days"]), len(sector(page)["volumeWhite"]))
                loaded = page["days"] + loaded
            self.assertGreater(len(loaded), terminal.MAX_LENGTH)
            self.assertEqual(loaded, days)
            self.assertEqual(terminal.history(DAY, days[0], "native")["days"], [])
            chart = terminal_api.get("/terminal/api/charts", dict(query, codes=[symbol], since=[days[0]]))[symbol]
            self.assertEqual(chart["bars"][0][:4], [7, 9, 6, 8])  # anchored to factor 2 on DAY
            self.assertIsNone(chart["bars"][1])
            short = terminal.charts(DAY, symbol, 250, "native")[symbol]
            self.assertEqual(short, {k: v[-250:] for k, v in chart.items()})
            flows = terminal_api.get("/terminal/api/flows", dict(query, sector=[SEMI], since=[days[0]]))
            self.assertEqual(flows["days"], days)
            self.assertIsNone(flows["flow"][0])  # not a constituent on this earlier day
            first, pivot, end = days[0], "2022-06-01", "2023-01-04"
            result = terminal_api.get("/terminal/api/strength", dict(query, start=[first], end=[end], pivot=[pivot]))
            self.assertEqual(sector(result)["stocks"][0]["stock"], 25)
            card = dict(mode="volume", sectorId=SEMI, feed="native", start=first, end=end,
                        span=10, cursor=days[31], viewEnd=days[40], pin=days[5], segment=dict(pivot=pivot))
            proof = terminal_api.freeze(DAY, symbol, dict(card, b3=True), VERSION)
            self.assertNotIn("b3", proof)
            self.assertEqual(proof["marketActivity"], days.index(end))
            self.assertEqual(proof["segment"]["stockLegs"], [12.5, 11.111111])
            self.assertEqual(proof["pin"], days[5])
            for invalid in [dict(cursor=days[30]), dict(pin="2021-01-09"), dict(span=251),
                            dict(viewEnd="2025-06-25"), dict(start="2021-01-03")]:
                with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                    terminal_api.freeze(DAY, symbol, dict(card, **invalid), VERSION)
            for invalid in ("2021-01-03", "2025-06-25", "2021-02-29"):
                with self.assertRaises(ValueError):
                    terminal.charts(DAY, symbol, feed="native", since=invalid)
            with self.assertRaisesRegex(ValueError, "版本"):
                terminal_api.get("/terminal/api/history", dict(query, before=[DAY], version=["stale"]))

    def test_dated_membership_breadth_screen_and_five_session_coverage(self):
        case = terminal.snapshot(DAY)
        self.assertEqual(terminal.calendar()["latestFull"], "2025-06-25")
        self.assertEqual(case["versions"]["stocks"], VERSION)
        row = sector(case)
        self.assertEqual((row["members"], row["valid"], row["up"]), (4, 2, 1))
        self.assertEqual((row["b1"], row["b1Valid"]), (1, 1))
        self.assertEqual((row["flow"], row["flowCount"], row["flow5"], row["flow5Count"]), (0, 2, 5, 1))
        self.assertEqual(row["top3InflowShare"], 100)
        self.assertEqual(case["flow"][0]["mf"], 0)
        self.assertIsNone(case["flow"][0]["rank"])
        self.assertTrue(row["flowIncomplete"])
        self.assertEqual((row["recent"][-1]["quoted"], row["recent"][-1]["flowCount"]), (3, 2))
        self.assertIsNone(row["recent"][-1]["flow"])
        self.assertEqual(case["market"]["b1Total"],1)
        self.assertEqual(case["flow"][0]["l1"], "电子")
        self.assertEqual(case["flow"][0]["mf_5d"], 5)
        self.assertEqual(terminal.snapshot(DAY, 1)["flow"], case["flow"])
        self.assertIsNone(case["flowSummary"]["all_mf"])
        self.assertIsNone(case["flow"][0]["contrib"])
        a, b, c = row["stocks"]
        self.assertEqual((a["name"], a["signals"], a["white"], a["yellow"]), ("甲", ["B1"], 10, 9))
        self.assertEqual(a["volumeRatio"], .8)
        self.assertIsNone(a["cap"])  # Older archives without bar.cap.
        self.assertAlmostEqual(a["prevVolumeRatio"], 90 / 110)
        self.assertIsNone(b["prevVolumeRatio"])
        self.assertIsNone(c["prevVolumeRatio"])
        self.assertNotIn("bars", a)
        self.assertEqual((b["name"], b["signals"]), ("ST乙", []))
        self.assertEqual((b["riskName"], b["canObserve"]), (True, False))
        self.assertIsNone(c["changePct"])
        tomorrow = terminal.snapshot("2025-06-25")
        self.assertEqual(sector(tomorrow, "801054.SI")["stocks"][0]["name"], "新名")
        self.assertEqual(tomorrow["flow"][0]["mf_share"], 100)
        self.assertAlmostEqual(tomorrow["flow"][0]["contrib"], 1000 / (13272.26 - 12462.69), places=4)

    def test_risk_flag_uses_review_day_name_and_distinguishes_missing_names(self):
        names = {"600001.SH": [["20230101", "20250624", "＊ ＳＴ甲"], ["20250625", "99999999", "新名"]],
                 "600002.SH": [["20230101", "99999999", "ST*乙"]]}
        self.db.execute("UPDATE meta SET value=? WHERE key='security_names'", (json.dumps(names),))
        self.db.commit()
        a, b, unknown = sector(terminal.snapshot(DAY))["stocks"]
        self.assertTrue(a["riskName"] and b["riskName"])
        self.assertFalse(a["canObserve"] or a["signals"] or a["b1Valid"])
        self.assertEqual((unknown["riskName"], unknown["canObserve"]), (False, False))
        lifted, = sector(terminal.snapshot("2025-06-25"), "801054.SI")["stocks"]
        self.assertEqual((lifted["riskName"], lifted["canObserve"]), (False, True))

    def test_chart_exact_anchor_price_scale_and_gap_alignment(self):
        charts = terminal.charts(DAY, ["600001.SH", "600002.SH", "600004.SH"], 3)
        self.assertNotIn("600004.SH", charts)
        first = charts["600001.SH"]
        self.assertEqual(first["bars"], [[9, 11, 8.5, 10, 100, 10, 9], None, [10, 12, 9, 11, 90, 10, 9]])
        self.assertEqual(first["dif"], [1, None, 1])
        self.assertEqual(first["j"], [5, None, 5])
        self.assertEqual(first["flags"], [2, None, 2])
        self.assertEqual(charts["600002.SH"]["bars"][0][:4], [10, 11, 9, 10])
        self.assertIsNone(charts["600002.SH"]["bars"][1])

    def test_interval_uses_prices_and_review_day_membership(self):
        result = terminal.interval(DAY, "2025-06-20", DAY)
        self.assertEqual(result["stocks"], {"600001.SH": 10, "600002.SH": -10,
                                           "600003.SH": None, "600004.SH": None})
        self.assertEqual(result["coverage"][SEMI], {"valid": 2, "members": 4})
        self.assertEqual(result["sectors"][SEMI], 0)
        self.assertEqual(result["advancing"][SEMI], 1)
        moved = terminal.interval("2025-06-25", "2025-06-20", DAY)
        self.assertEqual(moved["sectors"][SEMI], -10)
        self.assertEqual(moved["sectors"]["801054.SI"], 10)


if __name__ == "__main__":
    unittest.main()

"""Exercise the actual same-origin endpoints, with temporary ledgers and a read-only archive."""
import http.client
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlencode
from uuid import uuid4

from dashboard import Handler, running_terminal
from workbench.engine import store
from workbench.service import current


class TradeRoutes(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)

        class TestHandler(Handler):
            ledger_path = Path(tmp.name) / "trades.sqlite3"
            journal_path = Path(tmp.name) / "notes.sqlite3"
            workspace_path = Path(tmp.name) / "workspace.sqlite3"

            def log_message(self, *_):
                pass

        server = ThreadingHTTPServer(("127.0.0.1", 0), TestHandler)
        self.port = server.server_port
        self.origin = f"http://127.0.0.1:{self.port}"
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.03})
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

    def call(self, path, *, query=None, payload=None, expected=200, origin=None):
        if query:
            path += "?" + urlencode(query)
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        try:
            headers = {"Origin": origin or self.origin, "Content-Type": "application/json"}
            body = json.dumps(payload, ensure_ascii=False).encode() if payload is not None else None
            conn.request("POST" if body is not None else "GET", path, body=body, headers=headers)
            resp = conn.getresponse()
            result = json.loads(resp.read())
            self.assertEqual(resp.status, expected, (path, result))
            return result
        finally:
            conn.close()

    def observe(self, code, day):
        return dict(type="observe", caseId="roundtrip", requestId=uuid4().hex, day=day, version=0,
                    data=dict(code=code, name="客户端名称", thesis="复核申万行业资金与趋势",
                              evidence={"source":"伪造", "day":"2099-01-01"}))

    def event(self, case, kind, day, data, expected=201):
        cmd = dict(type=kind, book=case["book"], caseId=case["id"], requestId=uuid4().hex,
                   version=case["version"], day=day, data=data)
        return self.call("/trade/cases/"+case["id"]+"/events", payload=cmd, expected=expected)

    def ledger(self, day, book="practice"):
        return self.call("/trade/cases", query={"day":day,"book":book})

    def test_same_origin_server_evidence_and_revision_conflicts(self):
        day, code = "2026-06-02", "600001.SH"
        trusted = dict(day=day, source="测试归档", market={"regime":"空"}, sector={"name":"设备"},
                       stock={"code":code, "name":"观察样本"})
        cmd = self.observe(code, day)
        with patch("app.opportunity.freeze", return_value=trusted) as freeze:
            self.call("/trade/cases", payload=cmd, expected=403, origin="http://other.example")
            freeze.assert_not_called()
            first = self.call("/trade/cases", payload=cmd, expected=201)
            retry = self.call("/trade/cases", payload=cmd, expected=201)
            self.assertEqual((first["name"], first["evidence"], retry),("观察样本", trusted, first))
        reason = {"reason":"缺少确认量"}
        case = self.event(first, "cancel", day, reason)
        self.event(first, "cancel", day, {"reason":"旧标签页"}, expected=409)
        self.assertEqual(case["status"],"cancelled")
        self.assertEqual(self.ledger(day,"personal")["cases"],[])
        self.assertEqual(self.ledger("2026-06-01")["cases"],[])
        self.assertEqual(len(self.ledger(day)["cases"][0]["events"]),2)

    def test_invalid_date_mode_and_endpoint(self):
        self.call("/trade/rotation", query={"day":"2026-02-30"}, expected=400)
        self.call("/trade/rotation", query={"day":"2026-06-02","mode":"bad"}, expected=400)
        self.call("/trade/cases", query={"day":"2026-06-02","book":"unknown"}, expected=400)
        self.call("/trade/other", expected=404)

    def test_pending_session_stays_closed_even_to_v6_and_direct_urls(self):
        day = "2026-12-08"
        pending = dict(stage="blocked", targetDay=day, verifiedDay=None, details=["仅缺基准"])
        # Reproduce the pending window even after the local feed advances past Dec 8.
        previous = dict(archiveDay="2026-12-07", verifiedDay=None, verifiedFrom=None)
        with patch("market_pipeline.status",return_value=pending), \
                patch("app.market_access.release_info",return_value=previous):
            self.assertEqual(self.call("/terminal/api/status"), pending)
            for path in ["/terminal/api/snapshot", "/terminal/api/charts", "/terminal/api/flows",
                         "/terminal/api/interval", "/trade/market","/trade/security","/trade/cases",
                         "/trade/rotation", "/trade/discover","/trade/candidates"]:
                data = self.call(path, query={"day":day, "feed":"v6"}, expected=409)
                self.assertIn("数据未齐",data["error"])
                self.assertNotIn("sectors",data)
            self.call("/api/history/search?asof=20261208", expected=409)
            self.call("/legacy/market-history.json",expected=409)
            self.call("/trade/cases", payload=self.observe("600000.SH", day),expected=409)
            for path in ["/terminal/api/calendar", "/trade/defaults"]:
                self.assertTrue(all(d < day for d in self.call(path,query={"feed":"v6"})["days"]))
            self.call("/terminal/api/retry", payload={}, origin="https://example.org", expected=403)
            with patch("market_pipeline.retry",return_value=pending) as retry:
                self.assertEqual(self.call("/terminal/api/retry",payload={}),pending)
                retry.assert_called_once()

    def test_unavailable_generation_and_empty_market(self):
        self.call("/terminal/api/calendar?feed=native&release=20261207-ffffffff", expected=409)
        with tempfile.TemporaryDirectory() as home, patch.dict("os.environ", {"TRADING_MARKET_HOME":home}):
            calendar = self.call("/terminal/api/calendar?feed=native")
            self.assertEqual(calendar["days"],[])
            self.assertIsNone(calendar["latestFull"])
            self.assertEqual(self.call("/terminal/api/status")["stage"],"empty")
            self.assertFalse(self.call("/trade/defaults")["partialDays"])

    def test_legacy_chart_names_follow_the_asof_date(self):
        if not current() or "2000-01-04" not in self.call("/terminal/api/calendar?feed=native")["days"]:
            self.skipTest("需要 2000 年历史样本")
        sec = self.call("/api/history/000001.SZ?asof=20000104&start=20000104")["stock"]
        self.assertEqual(sec["name"], "深发展A")
        self.assertIsNone(sec["delisted"])
        self.call("/api/history/600519.SH?asof=19901219",expected=404)

    def test_launcher_recognizes_own_history_endpoint(self):
        self.assertTrue(running_terminal(self.port))
        self.call("/terminal/api/calendar", query={"feed":"invalid"}, expected=400)

    def test_terminal_routes_and_evidence_are_as_of(self):
        if not current() or not store.DB.is_file() or not (store.STATE / "stocks.sqlite").is_file():
            self.skipTest("需要导入市场与证券历史库。")
        day, code = "2025-06-24", "688230.SH"
        info = self.call("/terminal/api/calendar")
        if day not in info["days"] or day in info["partialDays"]:
            self.skipTest("缺少 2025-06-24 整日归档。")
        self.call("/terminal/api/interval", query={"day":day,"start":day,"end":"2025-06-25"},expected=400)
        self.call("/terminal/api/charts", query={"day":day,"codes":code,"version":"旧版"},expected=400)
        self.call("/terminal/api/snapshot", query={"day":day,"length":"1001"},expected=400)
        self.call("/terminal/api/other",expected=404)
        cmd = self.observe(code, day)
        view = dict(mode="volume",sectorId="801081.SI",start="2025-06-20",end=day,
                    pin="2025-06-25",rank=1,performance=999)
        cmd["data"]["terminal"] = view
        self.call("/trade/cases",payload=cmd,expected=400)
        view["pin"] = "2025-06-20"
        case = self.call("/trade/cases",payload=cmd,expected=201)
        frozen = case["evidence"]["terminal"]
        self.assertEqual((case["evidence"]["level"], frozen["level"]), ("L2", "L2"))
        self.assertEqual((frozen["rank"], frozen["valid"]), (3,160))
        self.assertAlmostEqual(frozen["performance"],11.18,places=2)
        self.assertAlmostEqual(frozen["benchmark"],3.78,places=2)
        self.assertAlmostEqual(frozen["sectorActivity"],13.07,places=2)
        self.assertEqual(self.call("/trade/active",query={"day":day})[0]["code"],code)
        self.assertEqual(self.call("/trade/active",query={"day":"2025-06-23"}),[])
        self.assertEqual(self.call("/trade/active",query={"day":day,"book":"personal"}),[])

    def test_native_l1_card_freezes_one_industry_across_research_and_terminal(self):
        if not current() or not store.DB.is_file() or not (store.STATE / "stocks.sqlite").is_file():
            self.skipTest("需要导入市场与证券历史库。")
        day, code, sid = "2025-06-24", "688230.SH", "801080.SI"
        if day not in self.call("/trade/defaults")["days"]:
            self.skipTest("缺少 2025-06-24 整日归档。")
        cmd = self.observe(code, day)
        view = dict(mode="volume", feed="native", level="L1", start="2025-06-20", end=day,
                    sectorId="801081.SI", segment=dict(pivot="2025-06-23", level="L1"))
        cmd["data"]["terminal"] = view
        self.call("/trade/cases", payload=cmd, expected=400)
        view["sectorId"] = sid
        evidence = self.call("/trade/cases", payload=cmd, expected=201)["evidence"]
        reading, stock = evidence["terminal"], evidence["stock"]
        self.assertEqual(evidence["sector"]["id"], sid)
        self.assertEqual((stock["sectorId"], stock["activity"]["sectorId"]), (sid, sid))
        self.assertIn("申万一级", stock["activity"]["benchmark"])
        self.assertEqual((reading["sectorId"], reading["sector"]), (sid, "电子"))
        for obj in (evidence, reading, reading["segment"]):
            self.assertEqual(obj["level"], "L1")
        self.assertEqual(self.ledger(day)["cases"][0]["evidence"], evidence)

    def test_published_archive_from_discovery_to_attribution(self):
        code = "600000.SH"
        d0, d1, d2, d3 = ("2026-12-01","2026-12-02","2026-12-03","2026-12-04")
        if not current() or not store.DB.is_file() or not (store.STATE / "stocks.sqlite").is_file():
            self.skipTest("此用例需要本机发布的市场与证券历史库。")
        defaults = self.call("/trade/defaults")
        if any(day not in defaults["days"] for day in (d0,d1,d2,d3)):
            self.skipTest("此发行版缺少 2026-12-01 至 12-04 的固定验收区间。")
        self.assertEqual(defaults["day"],defaults["days"][-1])
        market = self.call("/trade/market",query={"day":d0})
        self.assertTrue(market["available"])
        self.assertTrue(market["market"]["volume"]["close"] > 0)
        rotation = self.call("/trade/rotation",query={"day":d0, "mode":"chips"})
        self.assertEqual(rotation["days"][-1],d0)
        self.assertEqual(rotation["counts"][-1],sum(row["rank"] is not None for row in rotation["rows"]))
        result = self.call("/trade/candidates",query={"day":d0,"q":code})
        self.assertEqual([r["code"] for r in result["rows"]], [code])
        stock = self.call("/trade/security",query={"day":d0,"code":code})
        self.assertEqual(stock["stock"]["code"],code)
        self.assertEqual(max(bar["day"] for bar in stock["bars"]),d0)

        case = self.call("/trade/cases",payload=self.observe(code,d0),expected=201)
        self.assertEqual(case["evidence"]["stock"]["code"],code)
        self.assertEqual(case["evidence"]["market"],market["market"])
        self.assertEqual(case["evidence"]["stock"]["bar"]["day"],d0)
        entry = stock["stock"]["close"]
        plan = dict(setup="样本确认",trigger="回踩成立",entry=entry,stop=round(entry-0.5,2),
                    budget=200,harvest="部分兑现",exit="关键位置失效")
        case = self.event(case,"plan",d0,plan)
        self.assertEqual((case["plan"]["plannedQty"],case["plan"]["plannedRisk"]),(400,200))
        windows = [self.call("/trade/fill-window",query={"day":day,"code":code}) for day in (d1,d2,d3)]
        self.assertTrue(all(w["available"] for w in windows))
        buy, partial, exit_price = [w["open"] for w in windows]
        trade = dict(qty=400,price=buy,fee=4,reason="按样本原价登记")
        self.event(case,"buy",d1,dict(trade,price=windows[0]["high"]+1),expected=400)
        case = self.event(case,"buy",d1,trade)
        self.event(case,"sell",d1,dict(trade,qty=100),expected=400)
        live = self.ledger(d1)
        h, = live["riskDesk"]["holdings"]
        self.assertEqual((h["sellableQty"],h["qty"],h["priceDay"]),(0,400,d1))
        self.assertEqual(h["marketValue"],round(windows[0]["close"]*400,2))
        self.assertEqual(h["unrealizedPnl"],round((windows[0]["close"]-buy)*400-4,2))
        case = self.event(case,"sell",d2,dict(trade,qty=100,price=partial,fee=1))
        self.assertEqual((case["position"]["qty"],case["position"]["sellableQty"]),(300,300))
        case = self.event(case,"sell",d3,dict(trade,qty=300,price=exit_price,fee=3))
        self.assertEqual(case["status"],"closed")
        self.event(case,"review",d3,dict(discipline="遵守预案",lesson="核对确认日及两次兑现"))
        after = self.ledger(d3)
        net = round(100*partial + 300*exit_price - 400*buy - 8, 2)
        self.assertEqual(after["cases"][0]["position"]["realizedPnl"],net)
        self.assertEqual((after["riskDesk"]["totalHoldings"],after["riskDesk"]["pendingBasis"]),(0,0))
        self.assertEqual(after["riskDesk"]["bySetup"][0]["label"],"样本确认")
        self.assertEqual(after["riskDesk"]["byDiscipline"][0]["netPnl"],net)
        self.assertEqual(self.ledger(d1)["cases"][0]["version"],3)
        self.assertEqual(self.ledger(d0)["cases"][0]["status"],"planned")
        self.assertFalse(self.ledger(d3,"personal")["cases"])

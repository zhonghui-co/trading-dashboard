from contextlib import closing
import sqlite3
import tempfile
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from app import lifecycle, riskbook


class LifecycleTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "test.sqlite3"
        self.version = 0
        self.case_id = "one"
        self.obs = dict(code="600000.SH", name="示例", thesis="缩量回踩待确认",
                        evidence={"day":"2026-12-01", "market":{"regime":"空"}})
        self.plan = dict(entry=10, stop=9.5, budget=520, trigger="收盘确认",
                         harvest="第四块砖复核", exit="原低点失守")
        self.buy = dict(price=10.2, qty=1000, fee=5, reason="触发后成交")

    def payload(self, kind, day, data):
        return {"type": kind, "day": day, "caseId": self.case_id, "requestId": str(uuid.uuid4()),
                "version": self.version, "data": data}

    def add(self, kind, day, data):
        case = lifecycle.record(self.payload(kind, day, data), self.path)
        self.version = case["version"]
        return case

    def planned(self):
        self.add("observe", "2026-12-01", self.obs)
        return self.add("plan", "2026-12-01", self.plan)

    def test_full_path_with_costs_t1_and_attribution(self):
        plan = self.planned()["plan"]
        self.assertEqual((plan["plannedQty"], plan["plannedRisk"], plan["setup"]), (1000, 500, "自主观察"))
        self.assertEqual(self.add("buy", "2026-12-02", self.buy)["position"]["sellableQty"], 0)
        first = self.add("buy", "2026-12-03", dict(self.buy, price=10.6,qty=200))["position"]
        self.assertEqual((first["sellableQty"], first["qty"]), (1000,1200))
        sell = dict(price=11,qty=600,fee=6,reason="按原预案部分兑现")
        partial = self.add("sell", "2026-12-03", sell)["position"]
        # FIFO: 600 shares were bought at 10.20, bearing three yuan of the buy fee.
        self.assertEqual((partial["realizedPnl"], partial["sellableQty"], partial["remainingCost"]), (471,400,6207))
        self.assertTrue(partial["overBudget"])
        self.assertEqual(partial["rMultiple"], 0.942)
        with self.assertRaisesRegex(ValueError, "当日可卖"):
            self.add("sell", "2026-12-03", sell)
        closed = self.add("sell", "2026-12-04", dict(sell,price=9,fee=5))
        self.assertEqual(closed["status"], "closed")
        self.assertEqual((closed["position"]["qty"],closed["position"]["realizedPnl"]), (0,-341))
        review = self.add("review", "2026-12-04", dict(discipline="部分偏离",lesson="成交价高于预案使风险增大"))
        self.assertEqual(review["status"], "reviewed")
        self.assertGreater(review["position"]["entryDeviationPct"], 2)
        snap = lifecycle.snapshot("2026-12-03", path=self.path)
        self.assertEqual((snap["cases"][0]["status"], snap["summary"]["realizedPnl"]), ("holding",471))
        self.assertEqual(snap["cases"][0]["version"],5)
        self.assertEqual(len(snap["cases"][0]["events"]),5)
        self.assertEqual(lifecycle.snapshot("2026-12-04",path=self.path)["summary"]["disciplines"]["部分偏离"], 1)
        self.assertEqual(lifecycle.snapshot("2026-12-04","personal",self.path)["cases"], [])

    def test_cancel_without_capital_and_backdating_guard(self):
        self.add("observe", "2026-12-02", self.obs)
        with self.assertRaisesRegex(ValueError, "较晚事件"):
            self.add("cancel", "2026-12-01", {"reason":"更早"})
        self.add("cancel", "2026-12-03", {"reason":"强度不够"})
        case = self.add("review", "2026-12-03", {"discipline":"遵守预案","lesson":"取消条件按预案触发"})
        self.assertIsNone(case["position"]["rMultiple"])
        self.assertEqual(lifecycle.snapshot("2026-12-03",path=self.path)["summary"]["realizedPnl"],0)
        self.assertEqual(lifecycle.snapshot("2026-12-01",path=self.path)["cases"],[])

    def test_idempotent_retries_and_concurrent_writers(self):
        cmd = self.payload("observe", "2026-12-01", self.obs)
        state = lifecycle.record(cmd, self.path)
        self.version = state["version"]
        op1 = self.payload("plan", "2026-12-01", self.plan)
        op2 = self.payload("cancel", "2026-12-01", {"reason":"未符合"})
        def attempt(op):
            try:
                return lifecycle.record(op, self.path)["version"]
            except lifecycle.Conflict:
                return "conflict"
        with ThreadPoolExecutor(2) as pool:
            self.assertCountEqual(pool.map(attempt,[op1,op2]), [2,"conflict"])
        cmd["data"] = dict(self.obs,evidence={"revised":True})
        self.assertEqual(lifecycle.record(cmd,self.path), state)
        cmd["data"]["thesis"] = "换了假设"
        with self.assertRaises(lifecycle.Conflict):
            lifecycle.record(cmd,self.path)

    def test_freeze_and_validate_plan_before_next_day_entry(self):
        self.add("observe","2026-12-01",self.obs)
        for data in [dict(self.plan, stop=10),dict(self.plan,budget=10),dict(self.plan,entry=float("nan")),
                     dict(self.plan,entry="10.00"),dict(self.plan,setup="长"*41)]:
            with self.assertRaises(ValueError):
                self.add("plan","2026-12-01",data)
        self.add("plan","2026-12-01",self.plan)
        for day in ("2026-12-01","2026-12-05","2026-02-30"):
            with self.assertRaises(ValueError):
                self.add("buy",day,self.buy)
        for data in [dict(self.buy,qty=-1),dict(self.buy,fee=-1),dict(self.buy,qty=True),dict(self.buy,price=0)]:
            with self.assertRaises(ValueError):
                self.add("buy","2026-12-02",data)
        with self.assertRaises(ValueError):
            self.add("plan","2026-12-01",dict(self.plan,stop=9))
        self.assertEqual(lifecycle.snapshot("2026-12-07",path=self.path)["cases"][0]["version"],2)

    def test_retired_setup_cannot_create_a_plan_but_old_events_still_replay(self):
        day = "2026-12-01"
        self.add("observe", day, self.obs)
        for setup in ("B3", "b3 候选", "B3 · 中继确认"):
            with self.subTest(setup=setup), self.assertRaisesRegex(ValueError, "暂停使用"):
                self.add("plan", day, dict(self.plan, setup=setup))
        state = self.add("plan", day, dict(self.plan, setup="B2"))
        self.assertEqual(state["plan"]["setup"], "B2")
        # Simulate a pre-retirement snapshot without editing the ledger.
        historical = state["events"]
        historical[-1]["data"]["setup"] = "B3"
        replay = lifecycle._project(self.case_id, "practice", historical, day)
        self.assertEqual(replay["plan"]["setup"], "B3")

    def test_star_board_sizing_and_exact_fee_release(self):
        self.add("observe","2026-12-01",dict(self.obs,code="688001.SH"))
        with self.assertRaises(ValueError):
            self.add("plan","2026-12-01",dict(self.plan,budget=99))
        state=self.add("plan","2026-12-01",dict(self.plan,budget=106.75))
        self.assertEqual(state["plan"]["plannedQty"],213)
        self.add("buy","2026-12-02",dict(self.buy,qty=213,price=10,fee=1))
        for qty in [71,71,71]:
            result=self.add("sell","2026-12-03",dict(self.buy,qty=qty,price=10,fee=0))
        self.assertEqual(result["position"]["realizedPnl"],-1)
        self.assertEqual(result["position"]["remainingCost"],0)


    def test_closed_trade_requires_evidence_on_every_fill_day(self):
        self.planned()
        self.add("buy", "2026-12-02", self.buy)
        self.add("sell", "2026-12-03", dict(self.buy, qty=400, price=10.5))
        self.add("sell", "2026-12-04", dict(self.buy, qty=600, price=10.6))
        path = self.path.with_name("prices.sqlite")
        def risk():
            return riskbook.build(lifecycle.snapshot("2026-12-04", path=self.path), path, "2026-12-04")
        with closing(sqlite3.connect(path)) as db:
            with db:
                db.execute("CREATE TABLE quote(code,day,c,factor)")
                db.executemany("INSERT INTO quote VALUES('600000.SH',?,?,1)",
                               [("20261201",10),("20261202",10.2),("20261204",10.6)])
            partial = risk()
            self.assertEqual(partial["pendingBasis"],1)
            self.assertEqual(partial["verifiedRealizedPnl"],0)
            self.assertEqual(partial["bySetup"],[])
            with db:
                db.execute("INSERT INTO quote VALUES('600000.SH','20261203',10.5,1)")
            complete = risk()
            self.assertEqual(complete["pendingBasis"],0)
            self.assertEqual(complete["verifiedRealizedPnl"],345)

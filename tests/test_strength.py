"""Manual market intervals, per-industry membership and server-side evidence."""
import unittest
from unittest.mock import patch

from app import strength, terminal_api
from app.terminal_history import UNCLASSIFIED


def bars(*values):
    return [[v, v, v, v] if v is not None else None for v in values]


class StrengthTest(unittest.TestCase):
    def setUp(self):
        self.days = ["2026-12-01", "2026-12-02", "2026-12-03"]
        self.a, self.p, self.b = self.days
        self.stock = dict(code="A", white=2, yellow=1, signals=["B1"])
        self.group = dict(id="I", name="行业", stocks=[dict(code="C"), self.stock, dict(code="B"), dict(code="D")],
                          volume=bars(100, 105, 110), chips=bars(100, 102, 115), up=2, valid=4, b1=1, b1Valid=4)
        self.snap = dict(day=self.b, days=self.days, version="frozen", feed="native", partial=False,
                         market=dict(volume=bars(100, 90, 80), chips=bars(100, 103, 107), regime={"volume": {}}),
                         sectors=[self.group, dict(id=UNCLASSIFIED, stocks=[dict(code="E")]),
                                  dict(id="J", stocks=[], volume=bars(None, 1, 2), chips=bars(1, 2, None))])
        self.window = dict(start=self.a, end=self.b, day=self.b, version="frozen",
                           stocks={"A": 20, "B": 20, "C": -10, "D": None, "E": 50},
                           coverage={"I": {"valid": 3}}, advancing={"I": 2}, sectors={"I": 10})
        self.settings = dict(band="counter", pivot=self.p, flags=["ahead", "both"], cross=False)

    def part(self, day, start, end, feed, level):
        self.assertEqual(level, self.snap.get("level", "L2"))
        self.assertEqual((day, feed), (self.b, "native"))
        if (start, end) == (self.a, self.b):
            return self.window
        self.assertIn((start, end), [(self.a, self.p), (self.p, self.b)])
        return dict(version="frozen", stocks={"A": 5, "B": 3 if start == self.a else 4},
                    sectors={"I": 3})

    def freeze(self, **changes):
        return strength.freeze(self.snap, self.window, "volume", "I", "A", {**self.settings, **changes})

    def test_bands_distinguish_direction_and_outperformance(self):
        for m, s, expected in ((2, 3, "lead"), (2, 2, "follow"), (2, -1, "opposite"), (-3, -2, "resist"),
                               (-3, -3, "lag"), (-3, 1, "counter"), (0, 1, "rise"), (0, -1, "fall"),
                               (0, 0, "flat"), (-3, 0, "flat"), (None, 9, None), (1, None, None)):
            self.assertEqual(strength.classify(m, s), expected)

    def test_tied_ranks_and_unavailable_endpoints(self):
        rows = strength.compare(self.snap, self.window, "volume")
        self.assertEqual((rows["unclassified"], rows["missingSectors"], rows["missingPrice"]), (1, 1, 1))
        group, = rows["sectors"]
        self.assertEqual((rows["market"], group["gain"], group["advantage"], group["benchmark"]), (-20, 10, 30, 10))
        self.assertEqual([(x["code"], x["rank"]) for x in group["stocks"]], [("A", 1), ("B", 1), ("C", 3)])
        self.assertEqual(set(group["stocks"][0]["flags"]), {"trend", "rising", "ahead", "signal"})
        self.assertEqual(strength.compare(self.snap, self.window, "chips")["sectors"][0]["band"], "lead")
        self.window["sectors"]["I"] = None
        row = strength.compare(self.snap, self.window, "volume")["sectors"][0]["stocks"][0]
        self.assertIsNone(row["excess"])
        self.assertNotIn("ahead", row["flags"])

    def test_each_leg_needs_both_industry_and_stock_lead(self):
        with patch.object(strength.terminal_data, "interval", side_effect=self.part):
            result = strength.compare(self.snap, self.window, "volume", self.p)
            a, b, c = result["sectors"][0]["stocks"]
            self.assertIn("both", a["flags"])
            self.assertNotIn("both", b["flags"])  # First leg only tied with peers.
            self.assertNotIn("both", c["flags"])  # No pivot price.
            self.group["volume"] = bars(100, 80, 110)
            with self.assertRaises(ValueError):
                self.freeze()
            self.group["volume"] = bars(100, None, 110)
            with self.assertRaises(ValueError):
                self.freeze()

    def test_risk_exclusion_preserves_peer_stats_rank_and_legacy_replay(self):
        self.group["stocks"][2].update(riskName=True, canObserve=False)  # B outranks A.
        self.group["stocks"][0].update(riskName=False, canObserve=False)  # C lacks a dated name.
        self.window["stocks"]["B"] = 23
        self.window["sectors"]["I"] = 11
        query = dict(day=[self.b], start=[self.a], end=[self.b], feed=["native"])
        card = dict(mode="volume", sectorId="I", start=self.a, end=self.b, feed="native")
        with patch.object(strength.terminal_data, "interval", side_effect=self.part), \
             patch.object(strength.terminal_data, "snapshot", return_value=self.snap), \
             patch.object(terminal_api.market_access, "verified", return_value=False):
            legacy = terminal_api.get("/terminal/api/strength", dict(query, universe=["legacy"]))
            default = terminal_api.get("/terminal/api/strength", query)
            self.assertEqual((legacy["universe"], legacy["riskExcluded"]), ("legacy", 0))
            self.assertEqual((default["universe"], default["riskExcluded"]), ("exST", 1))
            all_rows, = legacy["sectors"]
            group, = default["sectors"]
            self.assertEqual([x["code"] for x in all_rows["stocks"]], ["B", "A", "C"])
            self.assertEqual(group["stocks"], all_rows["stocks"][1:])
            self.assertEqual((group["benchmark"], group["valid"], group["up"]), (11, 3, 2))
            proof = terminal_api.freeze(self.b, "A", dict(card, segment=dict(flags=["ahead"])))
            self.assertEqual((proof["rank"], proof["valid"], proof["benchmark"]), (2, 3, 11))
            saved = proof["segment"]
            self.assertEqual((saved["universe"], saved["matched"], saved["eligible"]), ("exST", 1, 2))
            with self.assertRaisesRegex(ValueError, "ST"):
                terminal_api.freeze(self.b, "B", card)
            with self.assertRaisesRegex(ValueError, "旧卡"):
                self.freeze(universe="legacy")
            with self.assertRaises(ValueError):
                terminal_api.get("/terminal/api/strength", dict(query, universe=["other"]))

    def test_card_uses_pinned_server_evidence(self):
        with patch.object(strength.terminal_data, "interval", side_effect=self.part), \
             patch.object(strength.terminal_data, "snapshot", return_value=self.snap), \
             patch.object(terminal_api.market_access, "verified", return_value=False):
            args = dict(feed="native", start=self.a, end=self.b, mode="volume", sectorId="I",
                        segment={**self.settings, "market": 555, "rank": 88, "stock": -999})
            proof = terminal_api.freeze(self.b, "A", args, "frozen")
            self.assertEqual((proof["archiveVersion"], proof["verified"]), ("frozen", False))
            segment = proof["segment"]
            self.assertEqual((segment["market"], segment["stock"], segment["rank"]), (-20, 20, 1))
            self.assertEqual(segment["benchmarkLegs"], [3, 3])
            self.assertEqual((segment["matched"], segment["eligible"], segment["sort"]), (1, 3, "excess"))
            self.assertEqual(segment["label"], "逆势上行")
            self.assertEqual(segment["marketLegs"], [-10, -11.111111])
            self.assertEqual(segment["conditions"], ["跑赢行业等权", "前后两段均强"])

    def test_invalid_criteria_and_changed_releases_do_not_freeze(self):
        with patch.object(strength.terminal_data, "interval", side_effect=self.part):
            for kwargs in [dict(pivot=self.b), dict(pivot=self.a), dict(pivot=None), dict(pivot="2026-12-04"),
                           dict(band="lead"), dict(sort="unknown"), dict(flags=["unknown"]), dict(flags=["ahead"]*2), dict(cross="false")]:
                with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                    self.freeze(**kwargs)
        with patch.object(strength.terminal_data, "interval", return_value=dict(version="changed")):
            with self.assertRaisesRegex(ValueError, "版本"):
                self.freeze()
        for update in [dict(partial=True), dict(day=self.p), dict(version="x"),
                       dict(market=dict(volume=bars(0, 10, 20)))]:
            with self.assertRaises(ValueError):
                strength.compare({**self.snap, **update}, self.window, "volume")
        with self.assertRaises(ValueError):
            strength.compare(self.snap, {**self.window, "start": self.b}, "volume")

"""Two lists by signal date. All market fixtures here are synthetic and read-only."""
import unittest
from unittest.mock import patch

from app import market_access, overview_candidates as candidates, terminal_api, terminal_data as td


DAY = "2026-12-11"
DATES = ["2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", DAY, "2026-12-14"]
VERSION = "20261214-12345abc"


def stock(code, *signals, known=True, risk=False):
    return dict(code=code, name=code, signals=list(signals), canObserve=known, riskName=risk,
                close=10, changePct=1, cap=101, j=20, prevVolumeRatio=1, volumeRatio=.8)


class CandidateLists(unittest.TestCase):
    def setUp(self):
        self.addCleanup(candidates._past_hits.cache_clear)
        self.evidence = {d: dict(day=d, quotes=4, listed=5, suspended=1, factors=4,
                                 flows=4, benchmarks=32, benchmarkTarget=32) for d in DATES}
        self.groups = {d: [stock(k) for k in "ABCD"] for d in DATES}
        self.groups[DAY] = [stock("A", "B1", "首砖", "DD"), stock("B"), stock("C"), stock("D")]
        self.groups[DATES[1]] = [stock("A", "B2"), stock("B", "B1"), stock("C"), stock("D")]
        self.groups[DATES[4]][0] = stock("A", "单针")
        self.groups[DATES[5]][2] = stock("C", "B2")
        self.prices = {d: {k: (9, 1, None) for k in "ABCD"} for d in DATES}
        self.prices[DAY] = {k: (10, 1, None) for k in "ABCD"}
        self.prices[DATES[1]]["A"] = (11, 1, None)
        self.prices[DATES[4]]["A"] = (20, .4, None)
        self.prices[DATES[5]]["C"] = (10, 1, None)
        self.requests = []

        def constituents(version, date, include_unclassified, level):
            self.assertEqual(version, VERSION)
            self.assertTrue(include_unclassified)
            day = td._iso(date)
            self.requests.append(day)
            return {level: dict(stocks=self.groups[day])}, dict(quotes=4)

        def mock(target, key, **kwargs):
            replacement = patch.object(target, key, **kwargs)
            self.addCleanup(replacement.stop)
            return replacement.start()

        mock(td, "current", return_value=VERSION)
        mock(td.native, "sessions", return_value=tuple(td._compact(d) for d in DATES))
        mock(td.native, "sector_names", side_effect=lambda v, level: {level: "行业"+level})
        mock(candidates.review, "reader")
        mock(market_access, "verified_session", side_effect=self.evidence.get)
        self.coverage = mock(td.native, "coverage", return_value=dict(
            expected=5, quoted=4, suspended=1, missing=0, status="verified"))
        mock(td, "_constituents", side_effect=constituents)
        mock(td, "_prices", side_effect=lambda v, day: self.prices[day])

    def scan(self, **options):
        args = dict(day=DAY, level="L1", version=VERSION, feed="native")
        return terminal_api.get("/terminal/api/candidates", {k: [v] for k, v in {**args, **options}.items()})

    def test_relative_to_each_hit_including_fifth_trading_day(self):
        result = self.scan()
        self.assertTrue(result["historyComplete"])
        self.assertEqual(result["notice"], "")
        self.assertEqual(result["stats"], dict(signalDays=DATES[1:6], eligible=4, prior=3, today=1,
                                               watch=2, both=1, total=2, missing=0))
        a, b = result["rows"]
        self.assertEqual(a["reasons"], {DAY: ["B1", "首砖"], DATES[4]: ["单针"], DATES[1]: ["B2"]})
        self.assertEqual(a["returns"][DATES[4]], 25)
        self.assertLess(a["returns"][DATES[1]], 0)
        self.assertTrue(a["today"] and a["watch"])
        self.assertTrue(b["watch"] and not b["today"])
        self.assertEqual(b["sid"], "L1")
        self.assertEqual(self.scan(level="L2")["rows"][1]["sector"], "行业L2")
        self.assertEqual(set(self.requests), set(DATES[1:7]))

    def test_t_plus_one_and_no_high_water_mark_or_future_returns(self):
        self.groups[DATES[5]][3] = stock("D", "首砖")
        self.prices[DATES[1]]["B"] = (11, 1, None)
        self.prices[DATES[3]]["B"] = (13, 1, None)
        self.prices[DATES[-1]]["B"] = (14, 1, None)
        result = self.scan()
        self.assertEqual([r["code"] for r in result["rows"]], ["A", "D"])
        self.assertEqual(list(result["rows"][1]["returns"]), [DATES[5]])

    def test_risk_and_name_eligibility_at_both_dates(self):
        self.groups[DAY][0] = stock("A", "B1", risk=True)
        self.groups[DATES[1]][1] = stock("B", "B1", known=False)
        self.groups[DATES[4]][2] = stock("C", "首砖", risk=True)
        self.groups[DAY][3] = stock("D", "B2", known=False)
        result = self.scan()
        self.assertEqual(result["stats"]["eligible"], 2)
        self.assertEqual(result["rows"], [])

    def test_missing_prior_evidence_not_replaced_by_older_signal(self):
        del self.evidence[DATES[1]]
        self.groups[DATES[0]][1] = stock("B", "B1")
        result = self.scan()
        self.assertFalse(result["historyComplete"])
        self.assertIn("仅 4 日", result["notice"])
        self.assertEqual(result["stats"]["signalDays"], DATES[2:6])
        self.assertEqual([r["code"] for r in result["rows"]], ["A"])
        self.assertEqual(set(self.requests), set(DATES[2:7]))
        first = self.scan(day=DATES[0])
        self.assertEqual(first["stats"]["signalDays"], [])
        self.assertEqual(first["stats"]["today"], 1)
        self.assertFalse(first["historyComplete"])

    def test_missing_price_kept_in_details_never_counted_as_gain(self):
        del self.prices[DATES[4]]["A"]
        result = self.scan()
        self.assertFalse(result["historyComplete"])
        self.assertEqual(result["stats"]["missing"], 1)
        self.assertIsNone(result["rows"][0]["returns"][DATES[4]])
        self.assertFalse(result["rows"][0]["watch"])

    def test_price_comparison_never_uses_rounded_differences_or_mixed_basis(self):
        self.assertEqual(candidates._change((.3, 1, None), (.1, 3, None)), 0)
        self.assertGreater(candidates._change((10, 1, None), (10.000000001, 1, None)), 0)
        self.assertIsNone(candidates._change((10, None, 10), (11, 1, 11)))
        self.assertEqual(candidates._change((10, None, 4), (6, None, 5)), 25)

    def test_refuse_unverified_or_mismatched_review_date(self):
        for options in ({"version": "wrong"}, {"level": "L3"}, {"feed": "v6"}, {"day": "2026-12-06"}):
            with self.subTest(options=options), self.assertRaises(ValueError):
                self.scan(**options)
        del self.evidence[DAY]
        with self.assertRaisesRegex(ValueError, "核验"):
            self.scan()
        self.assertEqual(self.requests, [])

    def test_inconsistent_coverage_and_duplicate_membership(self):
        self.coverage.return_value["missing"] = 1
        with self.assertRaisesRegex(ValueError, "核验"):
            self.scan()
        self.coverage.return_value["missing"] = 0
        self.groups[DAY][3] = stock("C")
        with self.assertRaisesRegex(ValueError, "行业"):
            self.scan()


if __name__ == "__main__":
    unittest.main()

"""Regression checks for the standalone, fixed-date dual list."""
import json
import unittest

import preview_data as preview


DAY, T5, T4, T1 = preview.DAY, preview.BASE, "2026-12-07", "2026-12-10"


def stock(code, *signals, risk=False, known=True):
    return dict(dict.fromkeys(preview.STOCK_FIELDS), code=code, signals=signals, sid="1",
                sector="一级", canObserve=known, riskName=risk)


def pool(*stocks):
    return {s["code"]: s for s in stocks}


class Comparison(unittest.TestCase):
    def test_comparable_adjusted_prices(self):
        # A lower nominal close can still represent a gain after adjustment.
        self.assertEqual(preview._change((10, 1, None), (6, 2, None)), 20)
        self.assertEqual(preview._change((10, None, 4), (6, None, 5)), 25)
        self.assertEqual(preview._change((0.3, 1, None), (0.1, 3, None)), 0)
        tiny = preview._change((10, 1, None), (10.000000001, 1, None))
        self.assertGreater(tiny, 0)
        self.assertEqual(round(tiny, 6), 0)

    def test_missing_or_incompatible_endpoints(self):
        after = (10, 1, 2)
        for earlier in (None, (5, None, 1), (0, 1, 1), (float("nan"), 1, 1)):
            self.assertIsNone(preview._change(earlier, after))
        self.assertIsNone(preview._change(after, None))
        self.assertIsNone(preview._change(after, (10, None, None)))

    def test_each_signal_date_is_its_own_baseline(self):
        current = pool(stock("A", "B1", "首砖", "DD"), stock("B"), stock("C"))
        previous = {T5: pool(stock("A", "B1"), stock("B", "单针")),
                    T4: pool(stock("A", "B1", "B2")),
                    T1: pool(stock("A", "单针"), stock("C", "首砖"))}
        rates = {T5: {"A": -2, "B": 0.01, "C": -10}, T4: {"A": 1}, T1: {"C": 1e-9}}
        rows, stats = preview._select(current, current, previous, rates)
        self.assertEqual([r["code"] for r in rows], ["A", "B", "C"])
        self.assertTrue(all(r["watch"] for r in rows))
        self.assertEqual([stats[k] for k in ("today", "prior", "watch", "both", "missing")],
                         [1, 3, 3, 1, 1])
        self.assertEqual(rows[0]["reasons"], {DAY: ["B1", "首砖"], T1: ["单针"],
                                              T4: ["B1", "B2"], T5: ["B1"]})
        self.assertEqual(rows[0]["returns"], {T1: None, T4: 1, T5: -2})
        self.assertEqual(rows[2]["returns"], {T1: 1e-9})

    def test_gains_must_still_exist_today_and_start_on_a_hit(self):
        current = pool(stock("A"), stock("B", "B1"), stock("C", "B2"), stock("D"), stock("E"))
        previous = {T5: pool(stock("A", "B1"), stock("B", "B1")),
                    T1: pool(stock("C", "单针"), stock("D", "DD")),
                    "2026-12-03": pool(stock("E", "B1")), "2026-12-14": pool(stock("E", "B2"))}
        # A rose from 10 to 12 in the interval, then closed at 9. No hit at 12.
        rates = {T5: {"A": preview._change((10, 1, None), (9, 1, None)), "B": 0, "C": 1},
                 T1: {"A": preview._change((12, 1, None), (9, 1, None)), "D": 5}}
        rows, stats = preview._select(current, current, previous, rates)
        self.assertEqual([r["code"] for r in rows], ["B", "C"])
        self.assertEqual([r["returns"] for r in rows], [{T5: 0}, {T1: None}])
        self.assertEqual(stats["watch"], 0)
        self.assertEqual(stats["daily"][T5]["down"], 1)
        self.assertEqual(stats["daily"][T5]["flat"], 1)
        self.assertEqual(stats["daily"][T1]["missing"], 1)

    def test_observability_applies_to_both_dates(self):
        current = pool(stock("A", "B1", risk=True), stock("B", "单针", known=False),
                       stock("C", "B2"), stock("D"))
        earlier = pool(stock("A", "B1"), stock("B", "B1"), stock("C", "B1", risk=True),
                       stock("D", "B1", known=False))
        rows, stats = preview._select(current, current, {T5: earlier}, {T5: dict.fromkeys(current, 1)})
        self.assertEqual([r["code"] for r in rows], ["C"])
        self.assertEqual(rows[0]["reasons"], {DAY: ["B2"]})
        self.assertEqual(rows[0]["returns"], {})
        self.assertEqual((stats["eligible"], stats["prior"], stats["watch"]), (2, 0, 0))


class PublishedSample(unittest.TestCase):
    @unittest.skipUnless(preview.market_pipeline.release_root(preview.RELEASE), "本机缺少固定发布版")
    def test_published_counts_dates_and_chart_alignment(self):
        data = preview.build()
        json.dumps(data, allow_nan=False)
        stats, days = data["stats"], data["days"]
        self.assertEqual(days[-6:], [T5, T4, "2026-12-08", "2026-12-09", T1, DAY])
        self.assertEqual([stats[k] for k in ("eligible", "today", "prior", "watch", "both", "total")],
                         [5030, 125, 451, 275, 51, 349])
        self.assertEqual([stats["daily"][d]["up"] for d in days[-6:-1]], [112, 111, 54, 70, 58])
        rows = {r["code"]: r for r in data["rows"]}
        self.assertEqual(len(rows), len(data["rows"]))
        self.assertEqual(len(rows), stats["total"])
        for level in ("L1", "L2"):
            total = sum(s["eligible"] for s in data["sectors"] if s["level"] == level)
            self.assertEqual(total, stats["eligible"])
        for r in rows.values():
            chart = r["chart"]
            self.assertEqual(len(chart["bars"]), len(days))
            self.assertEqual(r["today"], DAY in r["reasons"])
            self.assertEqual(set(r["returns"]), set(r["reasons"]) - {DAY})
            self.assertEqual(r["watch"], any(v is not None and v > 0 for v in r["returns"].values()))
            for date, flags in zip(days[-6:], chart["flags"][-6:]):
                hits = [p for p in preview.PATTERNS if (flags or 0) & preview.td.SIGNALS[p]]
                self.assertEqual(hits, r["reasons"].get(date, []), (r["code"], date))
        # The five-session return is negative, but the 7th was a hit at 2.95.
        example = rows["002122.SZ"]
        self.assertLess(example["ret"], 0)
        self.assertAlmostEqual(example["returns"][T4], (2.98 / 2.95 - 1) * 100)
        self.assertTrue(example["today"] and example["watch"])


if __name__ == "__main__":
    unittest.main()

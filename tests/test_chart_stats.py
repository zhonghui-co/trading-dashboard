"""The viewport and later rows must not affect a historical stock reading."""
import sqlite3
import unittest

from app.chart_stats import studies


def date(n):
    return f"{n:08d}"


class ChartStudies(unittest.TestCase):
    def setUp(self):
        db = self.db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.executescript("""
            ATTACH DATABASE ':memory:' AS prices;
            CREATE TABLE prices.quote(code, day, o, h, l, c, factor, ao, ah, al, ac);
            CREATE TABLE prices.metric(code, day, basis, short, long, brick);
        """)

    def add(self, n, *, factor=1, archived=False):
        basis = "归档" if archived else "因子"
        factor = None if archived else factor
        price = n / (factor or 1)
        archive = n * 2 if archived else None
        self.db.execute("INSERT INTO prices.quote VALUES ('a', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        (date(n), *(price,) * 4, factor, *(archive,) * 4))
        self.db.execute("INSERT INTO prices.metric VALUES ('a', ?, ?, 19.9999, 69.9999, ?)",
                        (date(n), basis, n + .12345))

    def get(self, *days):
        result = studies(self.db, 'a', list(map(date, days)))
        self.assertEqual({len(x) for x in result.values()}, {len(days)})
        return result

    def test_causal_warmup_anchor_and_continuous_red_bricks(self):
        for n in range(1, 91):
            self.add(n, factor=1 if n < 40 else 2)
        # Adjusted prices 1/2, 2/2, ... 90/2 even for a one-bar viewport.
        end = self.get(90)
        for period in (10, 20, 40, 60):
            self.assertEqual(end["ma" + str(period)], [(91 - (period + 1) / 2) / 2])
        self.assertEqual(end["bbi"], [(45 - (2 + 5 + 11 + 23) / 16)])
        self.assertEqual(end["redRun"], [89])
        self.assertEqual(end["prevBrick"], [89.12345])
        self.assertEqual(end["short"], [19.9999])
        self.assertEqual(end["long"], [69.9999])
        self.add(91, factor=10)
        for key, array in self.get(*range(1, 91)).items():
            self.assertEqual(array[-1:], end[key])
        self.assertEqual(self.get(10)["ma10"], [5.5])

    def test_suspension_empty_and_restarted_warmup_after_basis_switch(self):
        for n in range(1, 70):
            self.add(n, archived=True)
        self.assertEqual(self.get(69)["ma60"], [39.5])
        for n in range(70, 95):
            if n != 80:
                self.add(n)
        result = self.get(69, 70, 80, 81, 93, 94)
        for v in result.values():
            self.assertIsNone(v[0])
            self.assertIsNone(v[2])
        self.assertIsNone(result["prevBrick"][1])
        self.assertEqual(result["prevBrick"][3], 79.12345)
        self.assertIsNone(result["bbi"][-2])
        self.assertIsNotNone(result["bbi"][-1])
        self.assertIsNone(result["ma40"][-1])

    def test_missing_metrics_do_not_remove_averages_or_invent_signals(self):
        for n in range(1, 25):
            self.add(n)
        self.db.execute("UPDATE prices.metric SET basis='归档' WHERE day=?", (date(23),))
        result = self.get(23, 24)
        self.assertEqual(result["redRun"], [None, None])
        self.assertEqual(result["long"], [None, 69.9999])
        self.db.execute("DROP TABLE prices.metric")
        self.db.execute("CREATE TABLE prices.metric(code,day,basis)")
        old = self.get(24)
        self.assertEqual(old["ma10"], [19.5])
        self.assertIsNotNone(old["bbi"][0])
        self.assertIsNone(old["short"][0])
        self.assertIsNone(old["brick"][0])
        # Exact anchor required for all fields.
        self.assertTrue(all(values == [None, None] for values in self.get(24, 25).values()))


if __name__ == "__main__":
    unittest.main()

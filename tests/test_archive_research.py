"""Exercise exact-date sector research using the distributed, content-addressed v6 archive."""
import unittest

from app import archive_research


class ArchivedResearch(unittest.TestCase):
    def test_archived_market_and_matching_day_sector_flows(self):
        data = archive_research.board("2026-12-08")
        self.assertTrue(data["partial"])
        self.assertTrue(data["available"])
        self.assertEqual(data["market"]["volume"]["close"], 16985.21)
        self.assertEqual(data["market"]["chips"]["close"], 16214.23)
        self.assertEqual(data["market"]["flow"], 378.01)
        semiconductor = next(row for row in data["sectors"] if row["id"] == "801081.SI")
        self.assertEqual(semiconductor["flow"], 103.05)
        self.assertIsNone(semiconductor["flowCount"])
        self.assertIsNone(semiconductor["breadthPct"])
        self.assertEqual(semiconductor["volume"]["pairedDays5"], 5)
        self.assertAlmostEqual(semiconductor["volume"]["excess5"],
                               semiconductor["volume"]["pct5"] - data["market"]["volume"]["pct5"], places=5)

    def test_earlier_day_uses_its_own_market_and_never_carries_later_flow(self):
        data = archive_research.board("2026-12-07")
        self.assertIsNone(data["market"]["flow"])
        self.assertEqual(data["market"]["volume"]["close"], 16780.20)
        self.assertIsNone(next(row for row in data["sectors"] if row["id"] == "801081.SI")["flow"])
        self.assertEqual(data["market"]["history"][-1]["day"], data["day"])

    def test_cross_year_uses_previous_archive_and_missing_sessions_do_not_roll(self):
        jan = archive_research.board("2026-01-05")
        self.assertLess(jan["market"]["history"][0]["day"], "2026-01-01")
        self.assertTrue(any(s["volume"]["pct20"] is not None for s in jan["sectors"]))
        self.assertFalse(archive_research.board("2026-12-06")["available"])
        with self.assertRaises(ValueError):
            archive_research.board("2026-02-30")

    def test_one_mode_before_chips_inception(self):
        first = archive_research.board("2010-01-04")
        self.assertIsNone(first["market"]["chips"]["close"])
        self.assertIsNone(first["market"]["volume"]["pct20"])
        self.assertTrue(all(row["chips"]["pct5"] is None for row in first["sectors"]))


if __name__ == "__main__":
    unittest.main()

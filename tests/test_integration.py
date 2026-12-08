"""Exercise the unified site's actual HTTP handler with an isolated journal."""
import http.client
import json
import sys
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlencode

PROJECT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT))
from dashboard import Handler


class SiteIntegration(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)

        class LocalHandler(Handler):
            journal_path = Path(temp.name) / "journal.sqlite3"

            def log_message(self, *_):
                pass

        self.http = ThreadingHTTPServer(("127.0.0.1", 0), LocalHandler)
        self.host, self.port = self.http.server_address
        self.origin = f"http://{self.host}:{self.port}"
        thread = threading.Thread(target=self.http.serve_forever, kwargs={"poll_interval": 0.02})
        thread.start()
        self.addCleanup(self.http.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(self.http.shutdown)

    def request(self, path, *, payload=None, origin=None):
        conn = http.client.HTTPConnection(self.host, self.port, timeout=8)
        try:
            headers = {"Origin": origin} if origin else {}
            body = None
            if payload is not None:
                body = json.dumps(payload, ensure_ascii=False).encode("utf8")
                headers["Content-Type"] = "application/json"
            conn.request("POST" if payload is not None else "GET", path, body=body, headers=headers)
            resp = conn.getresponse()
            return resp.status, resp.read()
        finally:
            conn.close()

    def payload(self, version, text):
        return {"version": version, "fields": {
            "hypothesis": text, "flow": "", "action": "观察", "risk": "",
            "harvest": "", "exit": "", "review": "",
        }}

    def test_versions_are_append_only_and_date_specific(self):
        path = "/desk/journal?day=2024-02-29"
        self.assertEqual(self.request(path)[0], 200)
        first = self.payload(0, "第一版盘后假设")
        second = self.payload(1, "复盘后补充的条件")
        self.assertIn(self.request(path, payload=first, origin=self.origin)[0], (200, 201))
        self.assertIn(self.request(path, payload=second, origin=self.origin)[0], (200, 201))
        stale = self.payload(1, "过时标签页的草稿")
        self.assertEqual(self.request(path, payload=stale, origin=self.origin)[0], 409)
        status, body = self.request(path)
        self.assertEqual(status, 200)
        history = json.loads(body)["history"]
        self.assertEqual([(row["version"], row["fields"]["hypothesis"]) for row in history],
                         [(2, second["fields"]["hypothesis"]), (1, first["fields"]["hypothesis"])])
        other_status, other_body = self.request("/desk/journal?day=2024-03-01")
        self.assertEqual(other_status, 200)
        self.assertEqual(json.loads(other_body)["history"], [])

    def test_simultaneous_saves_leave_one_revision(self):
        path = "/desk/journal?day=2024-03-04"
        self.assertEqual(self.request(path)[0], 200)
        payloads = [self.payload(0, "分支 A"), self.payload(0, "分支 B")]
        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(lambda p: self.request(path, payload=p, origin=self.origin)[0], payloads))
        success, conflict = sorted(results)
        self.assertIn(success, (200, 201))
        self.assertEqual(conflict, 409)
        self.assertEqual(len(json.loads(self.request(path)[1])["history"]), 1)

    def test_write_requires_same_origin(self):
        path = "/desk/journal?day=2024-03-05"
        for origin in (None, "https://other.example"):
            with self.subTest(origin=origin):
                self.assertEqual(self.request(path, payload=self.payload(0, "测试草稿"), origin=origin)[0], 403)
        self.assertEqual(json.loads(self.request(path)[1])["history"], [])

    def test_invalid_edit_keeps_last_saved_fields(self):
        path = "/desk/journal?day=2024-03-06"
        first = self.payload(0, "已有依据")
        self.assertEqual(self.request(path, payload=first, origin=self.origin)[0], 201)
        invalid = self.payload(1, "新的依据")
        del invalid["fields"]["risk"]
        self.assertEqual(self.request(path, payload=invalid, origin=self.origin)[0], 400)
        records = json.loads(self.request(path)[1])["history"]
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0]["fields"], first["fields"])

    def test_rejects_invalid_calendar_dates(self):
        for day in ("2025-02-29", "2024-13-01", "2024-3-1", ""):
            with self.subTest(day=day):
                path = "/desk/journal?day=" + day
                self.assertEqual(self.request(path)[0], 400)
                self.assertEqual(self.request(path, payload=self.payload(0, "测试草稿"), origin=self.origin)[0], 400)

    def test_trader_entry_points(self):
        for path in ("/", "/ui/app.js", "/legacy/index.html", "/legacy/coverage.json", "/workbench/"):
            with self.subTest(path=path):
                status, body = self.request(path)
                self.assertEqual(status, 200)
                self.assertTrue(body)

    def test_course_rule_links_resolve_to_original_text(self):
        status, rules_body = self.request("/knowledge/rules.json")
        self.assertEqual(status, 200)
        status, sources_body = self.request("/knowledge/sources.json")
        self.assertEqual(status, 200)
        sessions = {r["id"]: r for r in json.loads(sources_body)["sessions"]}
        rules = json.loads(rules_body)["rules"]
        self.assertTrue(all(ref in sessions for rule in rules for ref in rule["sources"]))
        session = sessions["20260415"]
        for source in (session["note"], session["transcripts"][0]):
            expected = PROJECT.parent / source
            with self.subTest(source=source):
                status, body = self.request("/desk/source?" + urlencode({"path": source}))
                if expected.exists():
                    self.assertEqual(status, 200)
                    self.assertEqual(body, expected.read_bytes())
                else:
                    self.assertEqual(status, 404)
        outside_catalog = "trading-dashboard/knowledge/README.md"
        status, _ = self.request("/desk/source?" + urlencode({"path": outside_catalog}))
        self.assertEqual(status, 404)

    def test_archive_manifest_links_to_both_data_series(self):
        status, body = self.request("/legacy/archive.js")
        self.assertEqual(status, 200)
        archive = json.loads(body.decode().strip().removeprefix("window.v6Archive=").rstrip(";"))
        coverage = json.loads(self.request("/desk/coverage")[1])
        self.assertEqual(archive["flow"]["date"], coverage["flowLatest"].replace("-", ""))
        for mode in ("volume", "chips"):
            years = archive["modes"][mode]["years"]
            first = years[min(years)]
            with self.subTest(mode=mode, year=min(years)):
                status, data = self.request("/legacy/data/" + first + ".js")
                self.assertEqual(status, 200)
                self.assertTrue(data.startswith(('window.onArchiveYear("' + first + '",').encode()))

    def test_runtime_and_test_files_are_private(self):
        for path in ("/journal.py", "/tests/test_integration.py", "/.local/journal.sqlite3", "/dev-crew.yaml"):
            with self.subTest(path=path):
                self.assertIn(self.request(path)[0], (403, 404))


if __name__ == "__main__":
    unittest.main()

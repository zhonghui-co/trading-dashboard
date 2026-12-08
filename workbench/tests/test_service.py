"""Exercise the mounted workbench HTTP routes on an ephemeral loopback port."""
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener

from workbench import service


class HTTPTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        class Quiet(service.WorkbenchHandler):
            def log_message(self, *args):
                pass

        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.server.server_port}"
        cls.opener = build_opener(ProxyHandler({}))

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(5)

    def request(self, path, method="GET"):
        return self.opener.open(Request(self.base + path, method=method), timeout=12)

    def test_entrypoint_and_static_boundary(self):
        with self.request("/workbench?tab=scan") as page:
            self.assertTrue(page.url.endswith("/workbench/?tab=scan"))
            self.assertIn(b"data/current.js", page.read())
        with self.request("/workbench/assets/course-workflow.html", "HEAD") as page:
            self.assertEqual(page.read(), b"")
            self.assertGreater(int(page.headers["Content-Length"]), 100)
        for path in ("/workbench/state/tushare/market.sqlite", "/workbench/project.json", "/workbench/assets/../../server.py"):
            with self.assertRaises(HTTPError) as failure:
                self.request(path)
            self.assertEqual(failure.exception.code, 404)
        with self.assertRaises(HTTPError) as failure:
            self.request("/api/prepare", "POST")
        self.assertEqual(failure.exception.code, 405)

    def test_no_market_archive(self):
        with tempfile.TemporaryDirectory() as root, patch.object(service.store, "ROOT", Path(root)):
            with self.request("/workbench/data/current.js") as pointer:
                self.assertEqual(pointer.read(), b"window.TRelease=null;\n")
            with self.request("/api/status") as status:
                self.assertIsNone(json.load(status)["version"])

    def test_installed_market_archive(self):
        version = service.current()
        if not version or not service.store.DB.is_file():
            self.skipTest("本机无已发布行情")
        with self.request("/workbench/data/releases/" + version + "/catalog.js", "HEAD") as response:
            self.assertGreater(int(response.headers["Content-Length"]), 0)
        with self.request("/api/review/evidence?day=" + version[:8] + "&version=" + version) as response:
            self.assertGreater(json.load(response)["quotes"], 0)
        with self.request("/api/history/600000.SH?asof=" + version[:8] + "&start=" + version[:8]) as response:
            self.assertIn("rows", json.load(response))


if __name__ == "__main__":
    unittest.main()

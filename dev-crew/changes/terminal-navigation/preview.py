"""Redirect old navigation links to the real terminal. See preview.py.txt for the historical demo."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import re
import sys
from urllib.parse import parse_qs, urlencode, urlsplit

ROOT = Path(__file__).resolve().parents[3]
TERMINAL = "http://127.0.0.1:8765/"
DEFAULT = {"feed": "native", "code": "000158.SZ"}


class Redirect(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.headers.get("Host") not in {f"{name}:{self.server.server_port}" for name in ("localhost", "127.0.0.1")}:
            return self.send_error(403)
        url = urlsplit(self.path)
        if url.path not in {"/", "/index.html"}:
            return self.send_error(410, "The prototype has been retired.")
        requested = parse_qs(url.query)
        params = DEFAULT.copy()
        if re.fullmatch(r"[0-9]{6}\.(?:SH|SZ|BJ)", requested.get("code", [""])[0]):
            params["code"] = requested["code"][0]
        if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", requested.get("day", [""])[0]):
            params["day"] = requested["day"][0]
        self.send_response(302)
        self.send_header("Location", TERMINAL + "?" + urlencode(params))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", "0")
        self.end_headers()

    do_HEAD = do_GET

    def do_POST(self):
        self.send_error(410, "The prototype has been retired.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="导航样稿已归档。旧链接跳转到 8765 正式工作台。")
    parser.add_argument("--port", type=int, default=8766, help="本机旧链接兼容端口")
    parser.add_argument("--open", action="store_true", help="直接启动或打开正式工作台")
    options = parser.parse_args()
    if options.open:
        print("导航样稿已归档，现打开正式工作台。", flush=True)
        os.execv(sys.executable, [sys.executable, "-B", str(ROOT / "dashboard.py"), "--open"])
    if options.port == 8765:
        parser.error("8765 是工作台端口，请使用其他端口兼容旧链接。")
    with ThreadingHTTPServer(("127.0.0.1", options.port), Redirect) as server:
        print(f"导航样稿已归档。http://127.0.0.1:{server.server_port}/ → {TERMINAL}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

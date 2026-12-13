"""Loopback entry point for the decision journal, course evidence and historical tools."""
import argparse
import http.client
import json
import mimetypes
import sqlite3
import webbrowser
from datetime import date
from functools import lru_cache
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

import journal
import lifecycle
import trade_api
from workbench.service import WorkbenchHandler, current

ROOT = Path(__file__).resolve().parent
TERMINAL_ASSETS = {
    f"/ui/{asset}.{ext}" for asset in ("terminal", "terminal-search", "charts", "research-pool")
    for ext in ("js", "css")
}


@lru_cache(maxsize=1)
def sources():
    catalog = json.loads((ROOT / "knowledge/sources.json").read_text(encoding="utf-8"))
    paths = {ref["path"] for ref in catalog["references"]}
    for session in catalog["sessions"]:
        paths.update(session["transcripts"])
        if session["note"]:
            paths.add(session["note"])
    return paths


class DashboardServer(ThreadingHTTPServer):
    # Chrome may reconnect all style, script and data requests at once on navigation.
    request_queue_size = 48


class Handler(WorkbenchHandler):
    journal_path = journal.DEFAULT_DB
    ledger_path = lifecycle.DEFAULT_DB

    def local_host(self):
        return self.headers.get("Host") in {f"{name}:{self.server.server_port}" for name in ("localhost", "127.0.0.1")}

    def file(self, root, relative):
        path = (root / relative).resolve()
        if root not in path.parents or not path.is_file():
            return self.json_response({"error": "本地资料尚未就绪"}, 404)
        kind = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if path.suffix in {".md", ".txt"}:
            kind = "text/plain"
        if kind.startswith("text/"):
            kind += "; charset=utf-8"
        return self.send_bytes(200, path.read_bytes(), kind, head=self.command == "HEAD")

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self.local_host():
            return self.json_response({"error": "请从本机地址打开"}, 403)
        parsed = urlsplit(self.path)
        path = unquote(parsed.path)
        args = parse_qs(parsed.query)
        day = args.get("day", [""])[0]
        if path.startswith(("/workbench/", "/api/")) or path == "/workbench":
            return self.serve_workbench(head=self.command == "HEAD")
        try:
            if path.startswith("/terminal/api/"):
                import terminal_api
                return self.json_response(terminal_api.get(path, args))
            if path.startswith("/trade/"):
                return self.json_response(trade_api.get(path, args, self.ledger_path))
            if path == "/desk/journal":
                return self.json_response({"history": journal.history(day, self.journal_path)})
            if path == "/desk/days":
                return self.json_response(journal.list_days(self.journal_path))
            if path == "/desk/coverage":
                coverage = json.loads((ROOT / "legacy/coverage.json").read_text(encoding="utf-8"))
                release = current()
                return self.json_response({**coverage, "workbench": str(date.fromisoformat(
                    f"{release[:4]}-{release[4:6]}-{release[6:8]}")) if release else None})
            if path == "/desk/source":
                name = args.get("path", [""])[0]
                if name in sources():
                    if name.startswith("trending-trade/assets/"):
                        self.send_response(302)
                        self.send_header("Location", "/workbench/assets/" + Path(name).name)
                        self.end_headers()
                        return
                    return self.file(ROOT.parent, name)
            if path == "/desk/philosophy":
                return self.file(ROOT / "knowledge", "我交易的势道术法器.md")
            if path in {"/", "/index.html", "/terminal", "/terminal/"}:
                return self.file(ROOT, "terminal.html")
            if path in {"/desk", "/desk/"}:
                return self.file(ROOT, "desk.html")
            if path in {"/journal", "/journal/"}:
                return self.file(ROOT, "index.html")
            if path in TERMINAL_ASSETS:
                return self.file(ROOT, path[1:])
            if path in {"/ui/app.js", "/ui/style.css", "/ui/desk.js", "/ui/desk-research.js", "/ui/desk.css", "/ui/discovery.js", "/ui/discovery.css", "/knowledge/rules.json", "/knowledge/sources.json"}:
                return self.file(ROOT, path[1:])
            if path.startswith("/legacy/"):
                relative = path[len("/legacy/"):] or "index.html"
                if Path(relative).suffix in {".js", ".json", ".css", ".html"}:
                    return self.file(ROOT / "legacy", relative)
        except KeyError:
            return self.json_response({"error": "未找到该路径或记录。"}, 404)
        except ValueError as exc:
            return self.json_response({"error": str(exc)}, 400)
        except (OSError, sqlite3.Error):
            return self.json_response({"error": "本机资料暂不可读，请检查数据目录。"}, 503)
        return self.json_response({"error": "未收录此路径"}, 404)

    def do_POST(self):
        origin = self.headers.get("Origin")
        if not self.local_host() or origin != "http://" + self.headers.get("Host", ""):
            return self.json_response({"error": "请在同一工作台内保存。"}, 403)
        parsed = urlsplit(self.path)
        if parsed.path != "/desk/journal" and not parsed.path.startswith("/trade/cases"):
            return self.json_response({"error": "此路径不接受保存。"}, 405)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 180000 or self.headers.get_content_type() != "application/json":
                raise ValueError("请求格式或大小不符。")
            payload = json.loads(self.rfile.read(length))
            if parsed.path.startswith("/trade/cases"):
                return self.json_response(trade_api.post(parsed.path, payload, self.ledger_path), 201)
            day = parse_qs(parsed.query).get("day", [""])[0]
            result = journal.save(day, payload, self.journal_path)
            return self.json_response(result, 201)
        except KeyError:
            return self.json_response({"error": "未找到该路径或记录。"}, 404)
        except (journal.Conflict, lifecycle.Conflict) as exc:
            return self.json_response({"error": str(exc)}, 409)
        except (ValueError, UnicodeError) as exc:
            return self.json_response({"error": str(exc)}, 400)
        except (OSError, sqlite3.Error):
            return self.json_response({"error": "未能写入本机复盘库，请保留表单内容后重试。"}, 503)


def running_terminal(port):
    """Reopen our local terminal on a second launcher click without changing the browser origin."""
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        conn.request("GET", "/terminal/api/calendar?feed=native")
        response = conn.getresponse()
        if response.status != 200:
            return False
        payload = json.loads(response.read(256000))
        return isinstance(payload, dict) and payload.get("feed") == "native" and isinstance(payload.get("days"), list)
    except (OSError, http.client.HTTPException, ValueError):
        return False
    finally:
        conn.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--open", action="store_true", help="在默认浏览器中打开工作台")
    options = parser.parse_args()
    try:
        http = DashboardServer(("127.0.0.1", options.port), Handler)
    except OSError as exc:
        if options.open and running_terminal(options.port):
            webbrowser.open(f"http://127.0.0.1:{options.port}/")
            parser.exit(0)
        parser.exit(1, f"启动失败（{exc}）。可用 --port 8766 另开站点。\n")
    with http:
        print(f"趋势交易工作台  http://127.0.0.1:{http.server_port}/", flush=True)
        if options.open:
            webbrowser.open(f"http://127.0.0.1:{http.server_port}/")
        try:
            http.serve_forever()
        except KeyboardInterrupt:
            pass

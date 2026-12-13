"""Local HTTP adapter for the read-only market archive and browser-owned accounts."""
import argparse
import csv
import io
import json
import mimetypes
import re
import sqlite3
from contextlib import closing
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from .engine import stock_names, data_audit, history_access as stock_history, pi_window, relative_returns, review, store
from .engine.history import summary as history_summary
from .engine.security_codes import lookup

HERE = Path(__file__).resolve().parent
VERSION = re.compile(r"[0-9]{8}-[0-9a-f]{8}")
PUBLIC = re.compile(r"/assets/(?:app\.js|data\.js|domain\.js|style\.css|course(?:-workflow)?\.html)|/index\.html")
READING = re.compile(r"/assets/reading/([a-f0-9]{16}\.(?:txt|pdf))")
RELEASE = re.compile(r"/data/releases/[0-9]{8}-[a-f0-9]{8}/(?:catalog|scanner|ALL|L[123]|s[0-9]+)\.js")


@lru_cache(maxsize=1)
def course_readings():
    """Historical attachment names point to the same files as the course library."""
    return json.loads((HERE / "assets/readings.json").read_text(encoding="utf8"))


def current():
    try:
        pointer = (store.ROOT / "data/current.js").read_text(encoding="utf8")
        version = json.loads(pointer.split("=", 1)[1].strip().rstrip(";"))
        return version if isinstance(version, str) and VERSION.fullmatch(version) else None
    except (OSError, ValueError, IndexError):
        return None


def archive_file(relative):
    file = (store.ROOT / relative).resolve()
    return file if store.ROOT in file.parents and file.is_file() else None


@lru_cache(maxsize=8)
def first_published_day(version):
    path = archive_file(f"data/releases/{version}/catalog.js")
    if path:
        catalog = json.loads(path.read_text(encoding="utf8").split("=", 1)[1].strip().rstrip(";"))
        return ((catalog.get("chartHistory") or {}).get("days") or catalog["days"])[0]


def earliest_replay():
    pointer = archive_file("data/history-start.json")
    if not pointer or pi_window.enabled():
        return None
    try:
        data = json.loads(pointer.read_text(encoding="utf8"))
        version = data["version"]
        if isinstance(version, str) and VERSION.fullmatch(version) and archive_file(f"data/releases/{version}/catalog.js"):
            return data
    except (ValueError, OSError, KeyError, TypeError):
        pass
    return None


def market_status():
    version = current()
    state = dict(app="zhixing-eod", apiVersion=3, version=version, readOnly=True, running=False,
                 relativeRanking=True, historyFloor=pi_window.floor(),
                 message="使用已发布的本机行情。" if version else "等待行情目录发布快照。")
    quality = archive_file("state/tushare/report-quality.json")
    if quality:
        try:
            report = json.loads(quality.read_text(encoding="utf8"))
            latest = report.get("localThrough") or report.get("day")
            state["closeQuality"] = dict(day=report.get("day"), status=report.get("status"),
                version=report.get("version"), localThrough=latest,
                sectors=(report.get("sessions", {}).get(latest) or {}).get("level2Exceptions", {}),
                missingOfficial={day: len(codes) for day, codes in report.get("missingOfficial", {}).items()})
        except (ValueError, OSError, TypeError, AttributeError):
            pass
    return state


class WorkbenchHandler(BaseHTTPRequestHandler):
    def send_bytes(self, code, data, content_type, head=False):
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "private,max-age=31536000,immutable" if code == 200 and "/releases/" in self.path else "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        if not head and self.command != "HEAD":
            self.wfile.write(data)

    def json_response(self, obj, code=200, head=False):
        self.send_bytes(code, json.dumps(obj, ensure_ascii=False).encode(), "application/json; charset=utf-8", head)

    def do_GET(self):
        with store.pin_release():
            self.serve_workbench()

    def do_HEAD(self):
        with store.pin_release():
            self.serve_workbench(head=True)

    def do_POST(self):
        self.json_response({"error":"行情服务提供只读查询。"}, 405)

    def serve_workbench(self, head=False):
        path = urlsplit(self.path).path
        if path == "/workbench":
            self.send_response(301)
            self.send_header("Location", "/workbench/" + ("?" + urlsplit(self.path).query if urlsplit(self.path).query else ""))
            self.end_headers()
            return
        if path.startswith("/workbench/"):
            relative = path.removeprefix("/workbench") if path != "/workbench/" else "/index.html"
            if relative == "/data/current.js":
                data = ("window.TRelease=" + json.dumps(current()) + ";\n").encode()
                return self.send_bytes(200, data, "application/javascript; charset=utf-8", head)
            if PUBLIC.fullmatch(relative):
                file = (HERE / relative[1:]).resolve()
                if HERE not in file.parents:
                    file = None
            elif match := READING.fullmatch(relative):
                root = (HERE.parent / "knowledge").resolve()
                file = (root / course_readings().get(match[1], "")).resolve()
                if root not in file.parents:
                    file = None
            elif RELEASE.fullmatch(relative):
                file = archive_file(relative[1:])
            else:
                file = None
            if not file or not file.is_file():
                return self.json_response({"error":"文件未收录"}, 404, head)
            content_type = ("text/plain" if file.suffix == ".md" else
                            mimetypes.guess_type(file.name)[0] or "application/octet-stream")
            try:
                data = file.read_bytes()
            except OSError:
                return self.json_response({"error":"行情文件不可读或已切换版本"}, 404, head)
            return self.send_bytes(200, data, content_type + "; charset=utf-8", head)
        if path == "/api/status":
            return self.json_response(market_status(), head=head)
        if path == "/api/chart/range":
            state = market_status()
            try:
                state["first"] = first_published_day(state["version"]) if state["version"] else None
            except (ValueError, OSError, KeyError, IndexError):
                state["first"] = None
            return self.json_response(state, head=head)
        if path == "/api/chart/history-start":
            return self.json_response({"replay": earliest_replay(), "job": market_status()}, head=head)
        if path in ("/api/review/turn","/api/review/breadth","/api/review/evidence","/api/review/coverage","/api/review/ranking"):
            q=parse_qs(urlsplit(self.path).query)
            param=lambda k,default="":q.get(k,[default])[0]
            day=param("day");asof=param("asof",day);sector=param("sector","ALL")
            if not re.fullmatch(r"[0-9]{8}",day) or not re.fullmatch(r"[0-9]{8}",asof) or day>asof or param("col","0") not in ("0","1") or not re.fullmatch(r"ALL|[0-9]{6}\.SI",sector):
                return self.json_response({"error":"日期、行业或口径无效"},400)
            version=current()
            if not version or param("version")!=version or asof>version[:8]:
                return self.json_response({"error":"行情版本已变化，请刷新后重试"},409)
            try:
                if path.endswith("/ranking"):
                    start=param("start")
                    if not re.fullmatch(r"[0-9]{8}",start) or not (pi_window.floor() or "19901219")<=start<day:
                        return self.json_response({"error":"比较区间无效"},400)
                    data=relative_returns.rankings(version,start,day)
                elif path.endswith("/coverage"):
                    data=data_audit.inspect(day,day)
                elif path.endswith("/turn"):
                    data=review.frozen_turn(day,int(param("col","0")),asof,version)
                else:
                    with review.reader() as c:data=(review.breadth if path.endswith("/breadth") else review.evidence)(c,sector,day)
                return self.json_response(data,head=head)
            except (ValueError,sqlite3.Error):
                return self.json_response({"error":"当日复盘资料暂未就绪"},503)
        if path.startswith("/api/history"):
            try:
                with closing(stock_history.read_db()) as c:
                    if path=="/api/history/status":return self.json_response(history_summary(c),head=head)
                    params=parse_qs(urlsplit(self.path).query)
                    if path=="/api/history/search":
                        day=params.get("asof",[(current() or "")[:8]])[0]
                        if not re.fullmatch(r"[0-9]{8}",day):raise ValueError("日期格式错误")
                        with review.reader() as market:
                            rows=review.eligible_stocks(market,day).values()
                        if params.get("catalog")==["1"]:return self.json_response(list(rows),head=head)
                        q=lookup(params.get("q",[""])[0].strip()[:60])
                        hits=[r for r in rows if q.upper() in r["code"] or q in r["name"]] if q else []
                        return self.json_response(hits[:80],head=head)
                    match=re.fullmatch(r"/api/history/([0-9]{6}\.(?:SH|SZ))(\.csv)?",path)
                    if not match:return self.json_response({"error":"not found"},404,head)
                    day=params.get("asof",[(current() or "")[:8]])[0]
                    if not re.fullmatch("[0-9]{8}",day):raise ValueError("日期格式错误")
                    mode=params.get("basis",["qfq"])[0]
                    if match[2] and mode!="qfq":
                        return self.json_response({"error":"个股日线 CSV 使用前复权（qfq）"},400,head)
                    start=params.get("start",[None])[0]
                    if start and (not re.fullmatch("[0-9]{8}",start) or start>day):raise ValueError("日期范围错误")
                    try:
                        payload=stock_history.prices(c,match[1],day,mode,None if match[2] else 10000,start=start)
                    except KeyError:
                        return self.json_response({"error":"截至当日尚无该股记录"},404,head)
                    if not match[2]:
                        sec = payload["stock"]
                        with review.reader() as market:
                            names = store.meta(market, "security_names", {})
                        sec["name"] = stock_names.effective_name(sec["code"], sec["code"], day, names)
                    if match[2]:
                        buf=io.StringIO()
                        for row in payload["rows"]:row.update(code=match[1],mode=mode,anchor_day=(payload["anchor"] or {}).get("day"),anchor_factor=(payload["anchor"] or {}).get("factor"))
                        stock_history.export_rows(payload["rows"],buf)
                        return self.send_bytes(200,buf.getvalue().encode("utf-8-sig"),"text/csv; charset=utf-8",head)
                    return self.json_response(payload,head=head)
            except (ValueError,KeyError):return self.json_response({"error":"股票、日期或复权方式无效"},400,head)
            except Exception:return self.json_response({"error":"完整个股库尚未就绪"},503,head)
        self.json_response({"error": "未找到该入口"}, 404, head)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="读取本机已发布的趋势行情")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), WorkbenchHandler) as http:
        print(f"工作台 http://127.0.0.1:{http.server_port}/workbench/", flush=True)
        try:
            http.serve_forever()
        except KeyboardInterrupt:
            pass

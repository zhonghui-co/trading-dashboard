"""Same-code SW industry closes directly from the index publisher.

The daily report and the index history are fetched in different requests.
Neither client receives a TuShare token. Only complete batches reach a candidate.
"""
import datetime as dt
import gzip
import hashlib
import json
import math
import os
import re
import tempfile
import time
import urllib.parse
import urllib.request
from decimal import Decimal, InvalidOperation
from pathlib import Path

from .storage import atomic, digest, home, iso, now

SITE = "https://www.swsresearch.com"
REFERER = SITE + "/institute_sw/allIndex/releasedIndex"
REPORT = "index_analysis/index_analysis_report"
TREND = "index_publish/trend"
SOURCE = "申万宏源研究"
PROTOCOL = "swsresearch-report-trend-v1"
USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36"


class IncompleteIndex(ValueError):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def fetch(endpoint, params):
    if endpoint not in (REPORT, TREND):
        raise IncompleteIndex("指数发布路径无效")
    url = SITE + "/institute-sw/api/" + endpoint + "/?" + urllib.parse.urlencode(params)
    request = urllib.request.Request(url, headers={"Referer": REFERER, "User-Agent": USER_AGENT,
                                                  "Accept": "application/json,text/plain,*/*"})
    for attempt in range(3):
        try:
            with urllib.request.build_opener(NoRedirect).open(request, timeout=25) as r:
                if r.status != 200:
                    raise OSError
                payload = r.read(8 * 1024 * 1024)
            unpack(payload)
            return payload
        except (ValueError, OSError):
            if attempt == 2:
                raise IncompleteIndex("申万原始发布暂不可用") from None
            time.sleep(2 ** attempt)


def unpack(payload):
    response = json.loads(payload)
    if not isinstance(response, dict) or str(response.get("code")) != "200" or "data" not in response:
        raise IncompleteIndex("申万原始发布格式异常")
    return response["data"]


def close_price(value):
    try:
        result = Decimal(str(value))
        if not result.is_finite() or not math.isfinite(float(result)) or result <= 0:
            raise IncompleteIndex("官方指数收盘无效")
        return result
    except (TypeError, InvalidOperation, OverflowError):
        raise IncompleteIndex("官方指数收盘格式异常") from None


def parse_rows(rows, *, code=None):
    result = {}
    if not isinstance(rows, list):
        raise IncompleteIndex("申万原始行格式异常")
    for item in rows:
        if not isinstance(item, dict):
            raise IncompleteIndex("申万原始行格式异常")
        symbol, stamp = item.get("swindexcode"), item.get("bargaindate")
        if not isinstance(symbol, str) or not re.fullmatch("[0-9]{6}", symbol) or code and symbol != code:
            raise IncompleteIndex("申万指数代码不匹配")
        if not isinstance(stamp, str):
            raise IncompleteIndex("申万指数日期异常")
        if "T" in stamp:
            ts = dt.datetime.fromisoformat(stamp)
            if ts.utcoffset() != dt.timedelta(hours=8):
                raise IncompleteIndex("申万指数日期时区异常")
            day = ts.date()
        else:
            day = dt.date.fromisoformat(stamp)
        key = (day.strftime("%Y%m%d"), symbol + ".SI")
        if key in result:
            raise IncompleteIndex("申万指数返回重复日期或代码")
        result[key] = close_price(item.get("closeindex"))
    return result


def report_params(start, end, page):
    return dict(page=page, page_size=50, index_type="一级行业", start_date=iso(start),
                end_date=iso(end), type="DAY", swindexcode="all")


def report(days, sectors, get):
    """Read small contiguous windows. A distant regime anchor is queried separately."""
    result = {}
    for first in range(0, len(days), 7):
        part = days[first:first + 7]
        count = len(part) * len(sectors)
        for page in range(1, (count + 49) // 50 + 1):
            batch = get(REPORT, report_params(part[0], part[-1], page))
            if not isinstance(batch, dict) or batch.get("count") != count:
                raise IncompleteIndex("申万一级指数日报行数不足或行业名单变动")
            items = parse_rows(batch.get("results"))
            if result.keys() & items.keys():
                raise IncompleteIndex("申万一级指数日报分页重复")
            result.update(items)
    if set(result) != {(d, s) for d in days for s in sectors}:
        raise IncompleteIndex("申万一级指数日报与交易日或行业名单不符")
    return result


def verify_pair(daily, trends):
    for key, price in daily.items():
        if trends.get(key) != price:
            raise IncompleteIndex(f"{iso(key[0])} {key[1]} 的申万日报与指数历史缺项或不一致")


def save_blob(folder, name, data):
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = folder / (name + ".json.gz")
    with tempfile.NamedTemporaryFile(dir=folder, delete=False) as f:
        f.write(gzip.compress(data, compresslevel=5, mtime=0))
    os.replace(f.name, path)
    return digest(path)


def batch(days, sectors, *, getter=fetch, root=None):
    """Re-fetch both issuer publications. Never fill a current gap with another date."""
    root = root or home() / "sources"
    assets = {}
    def collect(endpoint, params):
        raw = getter(endpoint, params)
        key = hashlib.sha256(raw).hexdigest()
        target = root / "responses"
        if not (target / (key + ".json.gz")).is_file():
            save_blob(target, key, raw)
        elif hashlib.sha256(gzip.decompress((target / (key + ".json.gz")).read_bytes())).hexdigest() != key:
            raise IncompleteIndex("指数原件校验失败")
        assets[key] = dict(endpoint=endpoint, params=params)
        return unpack(raw)

    days = sorted(set(days))
    if not days or not sectors:
        raise IncompleteIndex("申万官方收盘核对范围为空")
    daily = report(days, sectors, collect)
    trends = {}
    for sector in sorted(sectors):
        if not re.fullmatch(r"[0-9]{6}\.SI", sector):
            raise IncompleteIndex("申万一级行业代码无效")
        code = sector[:6]
        rows = collect(TREND, dict(swindexcode=code, period="DAY"))
        values = parse_rows(rows, code=code)
        trends.update({(d, sector): values.get((d, sector)) for d in days})
        if getter is fetch:
            time.sleep(.45)
    verify_pair(daily, trends)
    proof = dict(provider=SOURCE, source=REFERER, checkedAt=now().isoformat(), days=days,
                 fields=["swindexcode", "bargaindate", "closeindex"], count=len(daily), sha256=assets)
    key = hashlib.sha256(json.dumps(proof, sort_keys=True).encode()).hexdigest()
    atomic(root / "checks" / (key + ".json"), proof)
    return [(day, symbol, float(v)) for (day, symbol), v in sorted(daily.items())], key


def enabled():
    return (home() / "sources" / "benchmark-history.json").is_file()


def install_history(db, target):
    """Load a separately checked archive once. New release windows are always rechecked."""
    folder = home() / "sources"
    receipt = json.loads((folder / "benchmark-history.json").read_text(encoding="utf8"))
    sha = receipt["sha256"]
    if not re.fullmatch("[0-9a-f]{64}", sha) or receipt["through"] > target or receipt["protocol"] != PROTOCOL:
        raise IncompleteIndex("官方历史基准批次不匹配")
    path = folder / (sha + ".json.gz")
    if digest(path) != sha:
        raise IncompleteIndex("官方历史基准文件校验失败")
    with db:
        db.execute("CREATE TABLE IF NOT EXISTS issuer_history (sha TEXT PRIMARY KEY, through TEXT, n INTEGER)")
        previous = db.execute("SELECT sha,through FROM issuer_history").fetchall()
        if len(previous) > 1:
            raise IncompleteIndex("历史基准批次不唯一")
        if previous and previous[0][1] > receipt["through"]:
            raise IncompleteIndex("不能回退到更早的历史基准批次")
        if not previous or previous[0][0] != sha:
            rows = json.loads(gzip.decompress(path.read_bytes()))
            if len(rows) != receipt["n"] or not rows or any(d > receipt["through"] for d, _, _ in rows):
                raise IncompleteIndex("官方历史基准行数或日期不符")
            keys = {(d,s) for d,s,_ in rows}
            if len(keys) != len(rows):
                raise IncompleteIndex("官方历史基准日期和代码重复")
            for day, symbol in db.execute("SELECT day,code FROM price WHERE day<=? AND (code LIKE '%.SI' OR code='000300.SH')", (receipt['through'],)):
                if (day, symbol) not in keys:
                    raise IncompleteIndex(f"新批次缺少原有官方收盘 {iso(day)} {symbol}")
            db.execute("BEGIN IMMEDIATE")
            db.execute("DELETE FROM price WHERE day<=? AND (code LIKE '%.SI' OR code='000300.SH')", (receipt['through'],))
            db.executemany("INSERT INTO price(day,code,close) VALUES(?,?,?)", rows)
            db.execute("DELETE FROM issuer_history")
            db.execute("INSERT INTO issuer_history VALUES(?,?,?)", (sha, receipt["through"], len(rows)))
    return dict(protocol=PROTOCOL, archive=sha, through=receipt["through"], historicalRows=receipt["n"],
                archiveMissingCount=receipt.get("missingCount"),
                archiveLastGap=max(receipt.get("missing", {}), default=None),
                archiveCrossChecked=receipt.get("crossChecked"),
                industry=SOURCE, market="TuShare index_daily", proofs=[])


def refresh(db, days, sectors, info):
    rows, key = batch(days, sectors)
    with db:
        db.executemany("INSERT OR REPLACE INTO price(day,code,close) VALUES(?,?,?)", rows)
        db.executemany("INSERT OR REPLACE INTO checked VALUES(?,?,?)",
                       [(PROTOCOL, d, time.time()) for d in days])
    info["proofs"].append(key)

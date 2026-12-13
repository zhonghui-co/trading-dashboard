"""Retrieve, audit and register the first-party same-index benchmark history.

Run with the native feed installed. Originals and the exact missing close pairs
remain private under .local/market/sources. Never publishes a trading day.
"""
import argparse
import gzip
import hashlib
import json
import os
from contextlib import closing
from pathlib import Path
import time

from . import issuer
from .storage import active, atomic, digest, home, iso, now, readonly


def build(folder, days, sectors, provider=None):
    """Verify all input keys. Read cached originals, or resume a direct download."""
    folder = Path(folder)
    days = sorted(set(days))
    if len(days) < 7 or len(sectors) != 31:
        raise ValueError("核对交易日历和申万一级清单后再下载")
    calendar = set(days)
    blobs = {}

    def source(name, loader):
        path = folder / (name + ".json.gz")
        if not path.exists():
            if provider is None:
                raise ValueError(f"缺少历史原件 {name}")
            issuer.save_blob(folder, name, loader())
            time.sleep(.45)
        blobs[name] = digest(path)
        return gzip.decompress(path.read_bytes())

    def get(endpoint, params):
        if endpoint == issuer.TREND:
            key = params["swindexcode"]
        elif params["start_date"] == params["end_date"]:
            key = "extra-" + params["start_date"].replace("-", "")
        else:
            key = "daily-" + str(params["page"])
        return issuer.unpack(source(key, lambda: issuer.fetch(endpoint, params)))

    daily = issuer.report(days[-7:], sectors, get)
    prices = {}
    starts = {}
    for sector in sorted(sectors):
        code = sector[:6]
        trend = issuer.parse_rows(get(issuer.TREND, dict(swindexcode=code, period="DAY")), code=code)
        trend = {key: value for key, value in trend.items() if key[0] <= days[-1]}
        if not trend or any(k[0] not in calendar for k in trend):
            raise ValueError("申万历史交易日不符 " + sector)
        starts[sector] = min(d for d, _ in trend)
        prices.update(trend)
    issuer.verify_pair(daily, prices)
    direct = len(prices)
    # Other published sessions can be absent from the long charts. Only the
    # same day's official report and the very same index can supply a close.
    for d in days:
        gaps = {s for s in sectors if d >= starts[s] and (d, s) not in prices}
        if not gaps:
            continue
        result = get(issuer.REPORT, issuer.report_params(d, d, 1))
        rows = issuer.parse_rows(result["results"])
        if result["count"] != len(rows) or any(day != d for day, _ in rows):
            raise ValueError("历史指数日报日期或分页不匹配")
        for key, value in rows.items():
            if key[1] in gaps:
                prices[key] = value
            elif key in prices and prices[key] != value:
                raise ValueError("历史指数与当日日报冲突 " + str(key))
    supplemental = len(prices) - direct
    csi = "000300.SH"
    for year in range(1999, int(days[-1][:4]) + 1, 4):
        begin, end = str(year) + "0101", min(str(year + 3) + "1231", days[-1])
        def query():
            values = provider.fetch("index_daily", "ts_code,trade_date,open,high,low,close,pre_close,vol,amount",
                                    ts_code=csi, start_date=begin, end_date=end)
            return json.dumps(values).encode()
        for r in json.loads(source("csi300-" + str(year), query)):
            day = r["trade_date"]
            if (not begin <= day <= end or day not in calendar or r["ts_code"] != csi
                    or (day, csi) in prices):
                raise ValueError("沪深 300 日期、代码或唯一性不符")
            prices[day, csi] = issuer.close_price(r["close"])
    csi_days = {d for d, s in prices if s == csi}
    if not csi_days or any(d not in csi_days for d in days if d >= "20020104"):
        raise ValueError("沪深 300 日线存在缺口")
    starts[csi] = min(csi_days)
    missing = {d: sorted(s for s in starts if d >= starts[s] and (d, s) not in prices) for d in days}
    missing = {d: v for d, v in missing.items() if v}
    items = [[d, s, float(v)] for (d, s), v in sorted(prices.items())]
    raw = json.dumps(items, separators=(",", ":")).encode()
    staging = "checked-" + hashlib.sha256(raw).hexdigest()
    sha = issuer.save_blob(folder.parent, staging, raw)
    os.replace(folder.parent / (staging + ".json.gz"), folder.parent / (sha + ".json.gz"))
    receipt = dict(protocol=issuer.PROTOCOL, n=len(items), sha256=sha, through=days[-1], checked=now().isoformat(),
                   source=issuer.REFERER, rawFolder=folder.name, hashes=blobs, firstDates=starts,
                   industryTrend=direct, industryDaily=supplemental, market=len(csi_days), crossChecked=len(daily),
                   missing=missing, missingCount=sum(map(len, missing.values())))
    atomic(folder / "receipt.json", receipt)
    atomic(folder.parent / "benchmark-history.json", receipt)
    return receipt


def main():
    parser = argparse.ArgumentParser(description="首次建立申万原始发布和沪深 300 历史基准，后续由更新任务按日核验")
    parser.add_argument("--through", required=True, help="已收盘的目标交易日 YYYY-MM-DD")
    parser.add_argument("--offline", action="store_true", help="只校验已有本机原件")
    args = parser.parse_args()
    target = args.through.replace("-", "")
    if iso(target) != args.through or target > now().strftime("%Y%m%d") or (
            target == now().strftime("%Y%m%d") and now().hour < 15):
        parser.error("请选择已收盘的日期")
    base, _, fallback = active()
    if not base or fallback:
        parser.error("请先安装原生历史")
    os.environ["TRADING_MARKET_STAGE"] = str(home() / "sources" / "download")
    from ._engine.sync import Provider
    with closing(readonly(base / "state/tushare/market.sqlite")) as db:
        sectors = {s for s, in db.execute("SELECT id FROM sector WHERE level='L1'")}
    if args.offline:
        cal = home() / "sources" / ("life-" + target)
        history = [row for file in sorted(cal.glob("trade_cal-*.json.gz"))
                   for row in json.loads(gzip.decompress(file.read_bytes()))]
        days = [row["cal_date"] for row in history if str(row["is_open"]) == "1"]
        provider = None
    else:
        from ._engine.direct import trading_days
        provider = Provider()
        days = trading_days(provider, "19901219", target)
    if not days or min(days) != "19901219" or max(days) != target or len(days) != len(set(days)):
        parser.error("请先核对日历范围")
    folder = home() / "sources" / ("official-" + target)
    report = build(folder, days, sectors, provider)
    print({k: report[k] for k in ("n","through","industryTrend","industryDaily","market","crossChecked","missingCount")})


if __name__ == "__main__":
    main()

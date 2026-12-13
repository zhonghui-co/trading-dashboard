"""Same-origin HTTP adapter for the research desk and the case ledger."""
import re
from contextlib import closing
from datetime import date
from app import archive_research
from app import discovery

from app import journal
from app import lifecycle
from app import opportunity
from app import riskbook
from app import market_access
from workbench.engine import history_access, store


def fill_window(day, code):
    journal.check_day(day)
    if not isinstance(code, str) or not re.fullmatch(r"(?:6\d{5}\.SH|[03]\d{5}\.SZ)", code):
        raise ValueError("证券代码无效。")
    result = dict(day=day, open=None, high=None, low=None, close=None, available=False,
                  source="已发布日线 · 实际成交原价（元）")
    if day not in opportunity.calendar()["days"]:
        return result
    with closing(history_access.read_db()) as db:
        row = db.execute("SELECT o,h,l,c FROM quote WHERE code=? AND day=? AND vol>0",
                         (code,day.replace("-", ""))).fetchone()
    if row and all(v and v > 0 for v in row):
        result.update(zip(("open","high","low","close"),row))
        result["available"] = True
    return result


def get(path, args, ledger):
    def arg(key, default=""):
        return args.get(key,[default])[0]
    day = arg("day")
    if path == "/trade/defaults":
        from app import terminal_api
        available = terminal_api.get("/terminal/api/calendar", {"feed":[arg("feed", "native")]})
        partial = set(available["partialDays"])
        return {"day":available["latestFull"] or available["latestQuoted"],
                "version":available["version"], "days":[d for d in available["days"] if d not in partial],
                "partialDays":available["partialDays"], "latestSectorDay":available["latest"], **market_access.bounds()}
    if path == "/trade/market":
        if arg("feed") == "v6":
            return archive_research.board(day)
        return opportunity.board(day)
    if path == "/trade/discover":
        return discovery.run(day, {k:arg(k) for k in ("market","sector","stock") if k in args},
                             int(arg("limit","30")), int(arg("offset","0")))
    if path == "/trade/rotation":
        from app import rotation
        return rotation.panel(day, arg("mode", "volume"))
    if path == "/trade/candidates":
        return opportunity.candidates(day, sector=arg("sector"), query=arg("q"),
            signal=arg("signal"), limit=int(arg("limit","100")), sort=arg("sort","code"))
    if path == "/trade/security":
        return opportunity.detail(day, arg("code"))
    if path == "/trade/fill-window":
        return fill_window(day, arg("code"))
    if path == "/trade/active":
        journal.check_day(day)
        book = arg("book", "practice")
        if book not in lifecycle.BOOKS:
            raise ValueError("账本类型无效。")
        if not ledger.is_file():
            return []
        cases = lifecycle.snapshot(day, book, ledger)["cases"]
        return [dict(id=c["id"], code=c["code"], status=c["status"], day=c["createdDay"],
                     qty=c["position"]["qty"], stop=(c.get("plan") or {}).get("stop"),
                     pending="待核对" in (c.get("basisCheck") or ""))
                for c in cases if c["status"] in {"watching", "planned", "holding"}]
    if path == "/trade/cases":
        result = lifecycle.snapshot(day, arg("book","practice"), ledger)
        result["riskDesk"] = riskbook.build(result)
        return result
    raise KeyError(path)


def post(path, payload, ledger):
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), dict):
        raise ValueError("交易记录格式有误。")
    day = journal.check_day(payload.get("day"))
    if date.fromisoformat(day) > store.day_cn().date():
        raise ValueError("发生日不能晚于今天。")
    kind = payload.get("type")
    data = payload["data"]
    if path == "/trade/cases":
        if kind != "observe" or not isinstance(data.get("code"), str):
            raise ValueError("新建交易卡需要当日的证券代码与观察依据。")
        # The headline sector, stock benchmark and terminal tape must all
        # describe the same membership. Old cards and discovery use L2.
        terminal = data.get("terminal")
        level = terminal.get("level", "L2") if isinstance(terminal, dict) else "L2"
        if level != "L2" and data.get("screen") is not None:
            raise ValueError("联合筛选依据仅适用申万二级。")
        evidence = opportunity.freeze(day, data["code"], level=level)
        if data.get("sourceVersion") and data["sourceVersion"] != evidence.get("version"):
            raise lifecycle.Conflict("行情版本已更新，请重新核对个股图证。")
        stock = evidence["stock"]
        if terminal is not None:
            from app import terminal_api
            reading = terminal_api.freeze(day, stock["code"], terminal, evidence.get("version"))
            if level == "L1" and (stock["sectorId"] or terminal_api.UNCLASSIFIED) != reading["sectorId"]:
                raise ValueError("一级行业归属不一致，请重新核对。")
            evidence["terminal"] = reading
        if data.get("screen") is not None:
            evidence["screen"] = discovery.freeze(day, stock["code"], data["screen"])
            if evidence["screen"]["version"] != evidence["version"]:
                raise lifecycle.Conflict("行情版本已更新，请重新核对筛选依据。")
        payload = {**payload, "data": {"thesis":data.get("thesis"),"code":stock["code"],
                                       "name":stock["name"],"evidence":evidence}}
    else:
        match = re.fullmatch(r"/trade/cases/([a-zA-Z0-9_-]{1,100})/events", path)
        if not match:
            raise KeyError(path)
        if kind == "observe" or payload.get("caseId") != match[1]:
            raise ValueError("交易卡编号或操作不符。")
        if kind in {"buy","sell"} and payload.get("book","practice") == "practice":
            cases = lifecycle.snapshot(day, "practice", ledger)["cases"]
            case = next((c for c in cases if c["id"] == match[1]), None)
            if not case:
                raise ValueError("该练习卡在成交日尚不存在。")
            prices = fill_window(day, case["code"])
            if not prices["available"]:
                raise ValueError("此日缺少该股已发布的有效成交日线，无法核对练习成交。")
            price = data.get("price")
            if type(price) not in (float, int) or not prices["low"] <= price <= prices["high"]:
                raise ValueError(f"练习价格须在当日原价区间 {prices['low']} 至 {prices['high']} 元之内。")
    return lifecycle.record(payload, ledger)

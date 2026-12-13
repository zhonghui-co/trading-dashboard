"""Append-only, as-of records for a single long A-share trade idea."""
import hashlib
import json
import math
import re
import sqlite3
from collections import defaultdict
from contextlib import closing
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

from app.journal import check_day

DEFAULT_DB = Path(__file__).resolve().parents[1] / ".local" / "lifecycle.sqlite3"
BOOKS = ("practice", "personal")
DISCIPLINES = ("遵守预案", "部分偏离", "偏离预案")
STATUSES = ("watching", "planned", "holding", "closed", "cancelled", "reviewed")
MONEY = Decimal("0.01")
ZERO = Decimal(0)


class Conflict(Exception):
    """The writer used a stale revision or reused an idempotency key."""


def _db(path):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=8)
    db.row_factory = sqlite3.Row
    db.execute("""CREATE TABLE IF NOT EXISTS trade_events (
        book TEXT NOT NULL, case_id TEXT NOT NULL, version INTEGER NOT NULL,
        request_id TEXT NOT NULL, digest TEXT NOT NULL, day TEXT NOT NULL,
        saved TEXT NOT NULL, type TEXT NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY (book,case_id,version), UNIQUE (book,request_id)
    )""")
    return db


def _text(value, label, maximum=2000):
    if not isinstance(value, str) or not 0 < len(value.strip()) <= maximum:
        raise ValueError(f"请填写{label}（最多 {maximum} 字）。")
    return value.strip()


def _id(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", value):
        raise ValueError("交易或操作编号无效。")
    return value


def _book(value):
    if value not in BOOKS:
        raise ValueError("请选择个人或练习账本。")
    return value


def _money(data, key, label, minimum=ZERO, places=2):
    value = data.get(key)
    if type(value) not in (int, float) or abs(value) > 10**12 or not math.isfinite(value):
        raise ValueError(f"{label}数值无效。")
    value = Decimal(str(value))
    if value < minimum or value != value.quantize(Decimal(1).scaleb(-places)):
        raise ValueError(f"{label}须至少为 {minimum} 且最多 {places} 位小数。")
    return value


def _cash(value):
    return value.quantize(MONEY, rounding=ROUND_HALF_UP)


def _json(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def _event(row):
    return {"type": row["type"], "day": row["day"], "saved": row["saved"],
            "version": row["version"], "data": json.loads(row["body"])}


def _plan(code, data):
    entry = _money(data, "entry", "计划买价", Decimal("0.0001"), 4)
    stop = _money(data, "stop", "认错价", Decimal("0.0001"), 4)
    budget = _money(data, "budget", "风险预算", MONEY)
    if stop >= entry:
        raise ValueError("做多预案的认错价须低于计划买价。")
    shares = int(budget // (entry - stop))
    is_star = code.startswith(("688", "689"))
    if shares < (200 if is_star else 100):
        raise ValueError("按当前认错位和风险预算，可承受股数不足最低申报量。")
    planned = shares if is_star else shares // 100 * 100
    if planned > 10**9:
        raise ValueError("倒推的计划股数过大，请核对预算与价格单位。")
    setup = _text(data.get("setup") or "自主观察", "定式名称", 40)
    # Only new plans pass this check. Historical events replay verbatim.
    if re.match(r"B3(?![A-Z0-9])", setup, re.IGNORECASE):
        raise ValueError("该定式暂停使用，请刷新后重新选择。")
    return dict(setup=setup,
                entry=float(entry), stop=float(stop), budget=float(budget), plannedQty=planned,
                plannedRisk=float(_cash(planned * (entry - stop))), plannedValue=float(_cash(entry * planned)),
                trigger=_text(data.get("trigger"), "触发条件"), harvest=_text(data.get("harvest"), "部分兑现条件"),
                exit=_text(data.get("exit"), "退出条件"))


def _validated(kind, data, case, day):
    if not isinstance(data, dict):
        raise ValueError("事件内容格式有误。")
    if kind == "observe" and case is None:
        code = _text(data.get("code"), "证券代码", 12).upper()
        if not re.fullmatch(r"(?:6\d{5}\.SH|[03]\d{5}\.SZ)", code):
            raise ValueError("请选择沪深 A 股代码及交易所。")
        evidence = data.get("evidence")
        if not isinstance(evidence, dict) or not evidence or len(_json(evidence).encode()) > 100000:
            raise ValueError("观察记录需要冻结当时可见的行情证据。")
        return dict(code=code, name=_text(data.get("name"), "证券名称", 80),
                    thesis=_text(data.get("thesis"), "观察依据"), evidence=evidence)
    if case is None:
        raise ValueError("请先创建观察记录。")
    if day < case["lastDay"]:
        raise ValueError("此记录已有较晚事件，请到最新事件日期继续操作。")
    status = case["status"]
    if kind == "plan" and status == "watching":
        return _plan(case["code"], data)
    if kind == "cancel" and status in ("watching", "planned"):
        return {"reason": _text(data.get("reason"), "放弃原因")}
    if kind == "review" and status in ("closed", "cancelled"):
        if data.get("discipline") not in DISCIPLINES:
            raise ValueError("请选择执行纪律评价。")
        return {"discipline": data["discipline"], "lesson": _text(data.get("lesson"), "复盘结论")}
    if kind in ("buy", "sell") and status in ("planned", "holding"):
        if date.fromisoformat(day).weekday() >= 5:
            raise ValueError("成交应登记在交易日。")
        if day <= case["planDay"]:
            raise ValueError("盘后冻结预案，成交日期应晚于预案日。")
        qty = data.get("qty")
        if type(qty) is not int or not 1 <= qty <= 10**9:
            raise ValueError("成交数量须为正整数股。")
        if kind == "sell" and qty > case["position"]["sellableQty"]:
            raise ValueError("卖出股数超过当日可卖数量，昨日及更早买入的股数才可卖出。")
        price = _money(data, "price", "成交价格", Decimal("0.0001"), 4)
        fee = _money(data, "fee", "实际费用")
        return dict(price=float(price), qty=qty, fee=float(fee), reason=_text(data.get("reason"), "成交依据"))
    raise ValueError("当前阶段无法登记这项操作。")


def _project(case_id, book, events, day):
    """Replay in business order. Use dated FIFO lots for availability and allocated fees."""
    observed = events[0]
    state = dict(observed["data"], id=case_id, book=book, createdDay=observed["day"],
                 version=events[-1]["version"], lastDay=events[-1]["day"], status="watching",
                 plan=None, planDay=None, review=None, events=events)
    lots = []
    realized = fees = gross_buy = peak_risk = total_buy_cost = ZERO
    bought = sold = 0
    for event in events[1:]:
        kind, data = event["type"], event["data"]
        if kind == "plan":
            state.update(status="planned", plan=data, planDay=event["day"])
        elif kind == "cancel":
            state["status"] = "cancelled"
        elif kind == "review":
            state.update(status="reviewed", review=data)
        elif kind in ("buy", "sell"):
            price, qty, fee = Decimal(str(data["price"])), data["qty"], Decimal(str(data["fee"]))
            amount = _cash(price * qty)
            fees += fee
            if kind == "buy":
                bought += qty
                gross_buy += amount
                total_buy_cost += amount + fee
                lots.append({"day": event["day"], "qty": qty, "cost": amount + fee})
                stop = Decimal(str(state["plan"]["stop"]))
                exposure = sum((lot["cost"] - lot["qty"] * stop for lot in lots), ZERO)
                peak_risk = max(peak_risk, exposure)
            else:
                sold += qty
                left, removed = qty, ZERO
                for lot in lots:
                    if not left:
                        break
                    take = min(left, lot["qty"])
                    cost = lot["cost"] if take == lot["qty"] else _cash(lot["cost"] * take / lot["qty"])
                    left -= take
                    lot["qty"] -= take
                    lot["cost"] -= cost
                    removed += cost
                lots = [lot for lot in lots if lot["qty"]]
                realized += amount - fee - removed
            state["status"] = "holding" if bought > sold else "closed"
    plan = state["plan"]
    avg = gross_buy / bought if bought else None
    deviation = ((avg / Decimal(str(plan["entry"])) - 1) * 100) if bought else None
    planned_risk = Decimal(str(plan["plannedRisk"])) if plan else ZERO
    remaining_cost = float(sum((lot["cost"] for lot in lots), ZERO))
    position = dict(qty=bought-sold, sellableQty=sum(lot["qty"] for lot in lots if lot["day"] < day),
                    boughtQty=bought, soldQty=sold, totalFees=float(fees),
                    openCost=remaining_cost, remainingCost=remaining_cost, totalBuyCost=float(total_buy_cost),
                    entryAvg=round(float(avg), 4) if bought else None,
                    entryDeviationPct=round(float(deviation), 4) if bought else None,
                    realizedPnl=float(realized), peakRisk=float(_cash(peak_risk)),
                    overBudget=bool(plan and peak_risk > Decimal(str(plan["budget"]))),
                    rMultiple=round(float(realized / planned_risk), 4) if sold and planned_risk else None)
    state["position"] = position
    return state


def snapshot(day, book="practice", path=DEFAULT_DB):
    check_day(day)
    _book(book)
    grouped = defaultdict(list)
    with closing(_db(path)) as db:
        for row in db.execute("""SELECT * FROM trade_events WHERE book=? AND day<=?
                                 ORDER BY case_id,version""", (book, day)):
            grouped[row["case_id"]].append(_event(row))
    cases = [_project(key, book, events, day) for key, events in grouped.items()]
    cases.sort(key=lambda case: (case["lastDay"], case["events"][-1]["saved"], case["id"]), reverse=True)
    summary = {status: sum(case["status"] == status for case in cases) for status in STATUSES}
    summary.update(open=summary["holding"], total=len(cases),
                   realizedPnl=round(sum(c["position"]["realizedPnl"] for c in cases), 2),
                   openCost=round(sum(c["position"]["openCost"] for c in cases), 2),
                   reviewDue=summary["closed"] + summary["cancelled"],
                   overBudget=sum(c["position"]["overBudget"] for c in cases),
                   disciplines={key: sum(c["review"] is not None and c["review"]["discipline"] == key
                                         for c in cases) for key in DISCIPLINES})
    return {"day": day, "book": book, "cases": cases, "summary": summary}


def record(payload, path=DEFAULT_DB):
    if not isinstance(payload, dict):
        raise ValueError("交易事件格式有误。")
    day = check_day(payload.get("day"))
    case_id, request_id = _id(payload.get("caseId")), _id(payload.get("requestId"))
    version = payload.get("version")
    if type(version) is not int or version < 0:
        raise ValueError("交易版本无效。")
    book, kind, data = _book(payload.get("book", "practice")), payload.get("type"), payload.get("data")
    # Evidence is injected by the server and may have been corrected between retries.
    intent = {k: v for k, v in data.items() if k != "evidence"} if kind == "observe" and isinstance(data, dict) else data
    digest = hashlib.sha256(_json([case_id, day, version, kind, intent]).encode()).hexdigest()
    with closing(_db(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        retry = db.execute("SELECT digest,version FROM trade_events WHERE book=? AND request_id=?",
                           (book, request_id)).fetchone()
        if retry and digest != retry["digest"]:
            raise Conflict("该操作编号已用于另一项修改。")
        rows = db.execute("SELECT * FROM trade_events WHERE book=? AND case_id=? ORDER BY version", (book, case_id))
        events = [_event(row) for row in rows]
        if retry:
            return _project(case_id, book, events[:retry["version"]], day)
        if version != len(events):
            raise Conflict("该交易已更新，请刷新后重试。")
        state = _project(case_id, book, events, day) if events else None
        clean = _validated(kind, data, state, day)
        saved = datetime.now(timezone.utc).isoformat(timespec="microseconds")
        db.execute("INSERT INTO trade_events VALUES (?,?,?,?,?,?,?,?,?)",
                   (book,case_id,version+1,request_id,digest,day,saved,kind,_json(clean)))
        events.append(dict(version=version+1, day=day, saved=saved, type=kind, data=clean))
        return _project(case_id, book, events, day)

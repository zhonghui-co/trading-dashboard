"""Date boundaries shared by every market reader. Never inspect staging/."""
import json
import re
from functools import lru_cache
from workbench.engine import store


class PendingDay(ValueError):
    pass


@lru_cache(maxsize=8)
def release_info(root):
    try:
        return json.loads((root / "manifest.json").read_text(encoding="utf8"))
    except FileNotFoundError:
        return {}


def bounds():
    manifest = release_info(store.ROOT)
    return {key: manifest.get(key) for key in ("archiveDay", "verifiedFrom", "verifiedDay")}


def verified(day):
    meta = bounds()
    return bool(meta["verifiedDay"] and (meta["verifiedFrom"] or meta["verifiedDay"]) <= day <= meta["verifiedDay"])


def verified_session(day):
    """Use the pinned publication, never the updater's candidate counts."""
    if verified(day):
        sessions = release_info(store.ROOT).get("verifiedSessions") or ()
        return next((s for s in sessions if s.get("day") == day), None)
    return None


def first_blocked_day():
    # An imported archive can contain old, explicitly qualified research data.
    # The current session is never unlocked by the mere existence of a bar.
    from market_pipeline import status
    job = status()
    today = store.day_cn().date().isoformat()
    target = job.get("targetDay") or today
    if verified(target):
        return None if target >= today else today
    return min(target, today)


def require(day, feed="native"):
    if not isinstance(day, str):
        return
    if re.fullmatch(r"[0-9]{8}", day):
        day = day[:4]+"-"+day[4:6]+"-"+day[6:]
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", day):
        return
    b = bounds()
    blocked = first_blocked_day()
    if (blocked and day >= blocked) or (feed != "v6" and b["archiveDay"] and day > b["archiveDay"]):
        raise PendingDay(f"{day} 数据未齐或核验尚未通过，无法查看当日行情。")

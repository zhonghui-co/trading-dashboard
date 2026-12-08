import re
import unicodedata

RISK = re.compile(r"^(?:(?:XD|XR|DR|G))?S?\*?ST",re.I)

def risk_name(name):
    return bool(RISK.match("".join(unicodedata.normalize("NFKC",name or "").split())))

def effective_name(code, current, day, history):
    return next((n for start,end,n in reversed(history.get(code,())) if start<=day<=end),current)

"""Location of the existing market-data installation. All runtime readers use mode=ro."""
import datetime as dt
import json
import os
from pathlib import Path

DEFAULT_ROOT = Path(__file__).resolve().parents[3] / "trending-trade"
ROOT = Path(os.environ.get("TRADING_DATA_ROOT") or DEFAULT_ROOT).expanduser().resolve()
STATE = ROOT / "state" / "tushare"
DB = STATE / "market.sqlite"

def meta(c,key,default=None):
    r=c.execute("SELECT value FROM meta WHERE key=?",(key,)).fetchone()
    return json.loads(r[0]) if r else default

def day_cn():
    return dt.datetime.now(dt.timezone(dt.timedelta(hours=8)))

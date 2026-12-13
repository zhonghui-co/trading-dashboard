"""Read a pinned EOD archive, historical exceptions and separately checked turnover observations."""
import argparse
import csv
import gzip
import json
import math
import os
from collections import defaultdict
from contextlib import closing, contextmanager
from pathlib import Path
import sqlite3
import tempfile

from .storage import digest, home, readonly, release_root


def _paths(version):
    root = release_root(version)
    if not root:
        raise ValueError("无可核对的行情版本")
    return root, home() / "audits" / version


def _supplements(market, path, sources):
    # Only accept named observations independently traced to actual daily_basic rows.
    grouped = defaultdict(dict)
    with path.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            code, day, file = row["code"], row["trade_date"], row["source_file"]
            if (row["source_code"] != code or not file.startswith("daily_basic-")
                    or not file.endswith(".json.gz") or (sources/file).resolve().parent != sources.resolve()):
                raise ValueError("换手率来源不符")
            if (code,day) in grouped[file]:
                raise ValueError("重复换手率")
            grouped[file][code,day] = float(row["turnover_rate_f"])
    for file, wanted in sorted(grouped.items()):
        for row in json.loads(gzip.decompress((sources/file).read_bytes())):
            key = row["ts_code"], row["trade_date"]
            if key not in wanted:
                continue
            value = wanted.pop(key)
            quote = market.execute("""SELECT vol,free,rate FROM bar LEFT JOIN turnover USING(code,day)
                                       WHERE code=? AND day=?""", key).fetchone()
            if (not quote or quote[2] is not None or not quote[1] or quote[1] <= 0 or quote[0] is None
                    or quote[1] != row["free_share"] or not math.isfinite(value) or value < 0
                    or row["turnover_rate_f"] != value or abs(quote[0]/quote[1]-value) > .000050001):
                raise ValueError("换手率与原价、股本或原件不符 " + " ".join(key))
            yield (*key, value, file)
        if wanted:
            raise ValueError("换手率缺少对应的原件记录")


def build(version):
    """Materialize small lookup tables only. The release itself remains immutable."""
    root, folder = _paths(version)
    summary = json.loads((folder/"summary.json").read_text(encoding="utf-8"))
    flags = folder/"security-days.csv"
    if summary["version"] != version or summary["files"][flags.name] != digest(flags):
        raise ValueError("证券日审计与版本不匹配")
    extra = folder/"turnover-supplement.csv"
    sources = home()/"sources"/("life-"+summary["last"])
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        path = Path(tmp)/"research.sqlite"
        with closing(sqlite3.connect(path)) as db, db:
            db.executescript("""
                CREATE TABLE metadata(version,manifest_sha256,supplements);
                CREATE TABLE exceptions(code TEXT,day TEXT,status TEXT,PRIMARY KEY(code,day)) WITHOUT ROWID;
                CREATE TABLE supplement(code TEXT,day TEXT,rate REAL,source_file TEXT,PRIMARY KEY(code,day)) WITHOUT ROWID;
            """)
            with flags.open(encoding="utf-8-sig", newline="") as f:
                rows = csv.DictReader(f)
                db.executemany("INSERT INTO exceptions VALUES(?,?,?)",
                               ((x["code"],x["trade_date"],x["status"]) for x in rows))
            db.execute("CREATE INDEX exception_day ON exceptions(day,code)")
            if extra.is_file():
                with closing(readonly(root/"state/tushare/market.sqlite")) as market:
                    db.executemany("INSERT INTO supplement VALUES(?,?,?,?)",
                                   _supplements(market, extra, sources))
            n = db.execute("SELECT count(*) FROM supplement").fetchone()[0]
            db.execute("INSERT INTO metadata VALUES(?,?,?)",(version,digest(root/"manifest.json"),n))
        path.chmod(0o600)
        os.replace(path,folder/path.name)
    return n


@contextmanager
def connect(version):
    """Expose quoted days in daily and all coverage exceptions in exceptions, including nonquotes."""
    root, folder = _paths(version)
    with closing(readonly(folder/"research.sqlite")) as db:
        if db.execute("SELECT version,manifest_sha256 FROM metadata").fetchall() != [(version,digest(root/"manifest.json"))]:
            raise ValueError("研究数据对应的行情版本不符")
        for name in ("stocks","market","benchmarks"):
            path = root/"state/tushare"/(name+".sqlite")
            db.execute("ATTACH DATABASE ? AS "+name,(path.resolve().as_uri()+"?mode=ro",))
        db.executescript("""
            CREATE TEMP VIEW daily AS
            SELECT q.code,q.day,q.o,q.h,q.l,q.c,q.prev,q.vol,q.amount,q.factor,q.cap,
                   b.free,b.flow,b.up,b.down,coalesce(t.rate,s.rate) AS turnover_rate_f,
                   CASE WHEN t.rate IS NOT NULL THEN 'release'
                        WHEN s.rate IS NOT NULL THEN 'supplement' END AS turnover_source,
                   e.status AS audit_flag
              FROM stocks.quote q
              JOIN market.bar b USING(code,day)
              LEFT JOIN market.turnover t USING(code,day)
              LEFT JOIN main.supplement s USING(code,day)
              LEFT JOIN main.exceptions e USING(code,day);
            PRAGMA query_only=ON;
        """)
        yield db


if __name__ == "__main__":
    args = argparse.ArgumentParser(description="按发布版建立证券日异常索引和已复核的换手率补充表")
    args.add_argument("version")
    version = args.parse_args().version
    print(version, "补取换手率", build(version))

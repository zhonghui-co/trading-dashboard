"""One-time, offline import. Only specific market files are allowed through."""
from contextlib import ExitStack, closing
import json
from pathlib import Path
import shutil
import sqlite3
import tempfile

from .storage import (DATABASES, PART, activate, atomic, current_root, home, iso,
                      metadata, now, readonly, validate_assets, version_at, writer)


def backup(source, stage, rev, progress):
    src, dst = source / "state/tushare", stage / "state/tushare"
    dst.mkdir(parents=True)
    with ExitStack() as stack:
        connections = {}
        for name, tables in DATABASES.items():
            path = src / (name + ".sqlite")
            if not path.exists() and name in {"benchmarks", "reviews"}:
                continue
            if path.is_symlink():
                raise ValueError("拒绝链接数据库")
            db = stack.enter_context(closing(readonly(path)))
            names = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if names != set(tables.split()):
                raise ValueError("行情库表结构不匹配 " + name)
            connections[name] = db

        def signature():
            return (version_at(source), metadata(connections["market"], connections["stocks"], rev),
                    [db.execute("PRAGMA data_version").fetchone()[0] for db in connections.values()])

        before = signature()
        if before[0] != rev:
            raise ValueError("导入期间源版本已切换")
        for name, db in connections.items():
            progress("备份 " + name)
            with closing(sqlite3.connect(dst / (name + ".sqlite"))) as out:
                db.backup(out, pages=8192)
                out.execute("PRAGMA journal_mode=DELETE")
        progress("导入图表分片")
        source_assets = source / "data/releases" / rev
        target_assets = stage / "data/releases" / rev
        target_assets.mkdir(parents=True)
        for file in source_assets.iterdir():
            if file.name == "checksums.json" or PART.fullmatch(file.name):
                if file.is_symlink():
                    raise ValueError("拒绝链接图表分片")
                shutil.copyfile(file, target_assets / file.name)
        (stage / "data/current.js").write_text(f'window.TRelease="{rev}";\n', encoding="ascii")
        if before != signature():
            raise ValueError("导入期间源库有更新，请等待上游作业完成")
    return before[1]


def compare(stage, rev):
    folder = stage / "state/tushare"
    with closing(readonly(folder / "market.sqlite")) as db, closing(readonly(folder / "stocks.sqlite")) as stocks:
        metadata(db, stocks, rev)
        db.execute("ATTACH DATABASE ? AS prices", ((folder / "stocks.sqlite").resolve().as_uri() + "?mode=ro",))
        days = dict(db.execute("SELECT day,count(*) FROM bar GROUP BY day"))
        quotes = dict(db.execute("SELECT day,count(*) FROM prices.quote GROUP BY day"))
        if not days or days != quotes or max(days) != rev[:8]:
            raise ValueError("两库逐日报价数量不符")
        # Both primary keys are (code,day). Equal cardinality plus an anti-join
        # checks the entire universe, including swapped tickers on the same day.
        mismatch = db.execute("""SELECT b.day,b.code FROM bar b NOT INDEXED
            LEFT JOIN prices.quote q USING(code,day) WHERE q.code IS NULL OR
            q.o IS NOT b.o OR q.h IS NOT b.h OR q.l IS NOT b.l OR q.c IS NOT b.c
            OR q.vol IS NOT b.vol OR q.factor IS NOT b.factor LIMIT 1""").fetchone()
        if mismatch:
            raise ValueError("历史原始价格、量或复权因子不一致 " + " ".join(mismatch))
        coverage = db.execute("""SELECT count(*),sum(status='limited'),sum(missing>0)
                                  FROM quote_coverage""").fetchone()
        last = db.execute("SELECT expected,quoted,suspended FROM quote_coverage WHERE day=?", (rev[:8],)).fetchone()
        if not last or last[1] != days[max(days)]:
            raise ValueError("归档日期缺少证券覆盖记录")
        return dict(firstDay=iso(min(days)), days=len(days), quotes=sum(days.values()),
                    coverageDays=coverage[0], limitedDays=coverage[1], missingDays=coverage[2],
                    lastCoverage=dict(zip(("expected","quoted","suspended"), last)))


def gaps(source, rev, stats):
    day = rev[:8]
    last = stats["lastCoverage"]
    details = [f'{iso(day)} 历史归档 · 报价 {last["quoted"]} · 停牌 {last["suspended"]} · 在籍 {last["expected"]}']
    try:
        quality = json.loads((source / "state/tushare/report-quality.json").read_text(encoding="utf8"))
        if quality["day"] == day:
            missing = len(quality.get("missingOfficial", {}).get(day, []))
            members = int(quality["sessions"][day]["gaps"].get("成分待核实", 0))
            if missing:
                details.append(f"归档日申万一级官方收盘缺 {missing} 项")
            if members:
                details.append(f"归档日申万二级成分待核 {members} 项")
    except (OSError, KeyError, ValueError, TypeError):
        pass
    return details


def import_history(source):
    source = Path(source).resolve()
    with writer():
        rev = version_at(source)
        if current_root():
            if current_root().name == rev:
                return current_root()
            raise ValueError("已有独立行情，禁止用旧归档覆盖")
        if iso(rev[:8]) >= now().date().isoformat():
            raise ValueError("归档仅接收过去日期，当日行情须经核验")
        staging = home() / "staging"
        staging.mkdir(exist_ok=True)
        stage = Path(tempfile.mkdtemp(dir=staging, prefix="import-"))
        def progress(text):
            atomic(home() / "job.json", dict(stage="checking", running=True, message=text, checkedAt=now().isoformat()))
            print(text, flush=True)
        try:
            epoch = backup(source, stage, rev, progress)
            progress("核对逐日报价、代码、价格、成交量和复权因子")
            stats = compare(stage, rev)
            progress("核对图表分片")
            assets = validate_assets(stage / "data/releases" / rev)
            manifest = dict(version=rev, archiveDay=iso(rev[:8]), verifiedDay=None, verifiedFrom=None,
                            importedAt=now().isoformat(), historyEpoch=epoch, assets=assets,
                            stats=stats, details=gaps(source, rev, stats), origin="trending-trade")
            root = activate(stage, manifest)
            atomic(home() / "job.json", {})
            return root
        except Exception:
            atomic(home() / "job.json", dict(stage="failed", running=False,
                   message="历史导入未完成，请核对源版本、文件和磁盘空间", checkedAt=now().isoformat()))
            raise
        finally:
            if stage.exists():
                shutil.rmtree(stage)

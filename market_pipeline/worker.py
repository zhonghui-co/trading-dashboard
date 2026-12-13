"""Single update process. The engine only ever sees a private staging tree."""
from contextlib import closing
import ctypes
import datetime as dt
import json
import math
import os
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile

from . import coverage, issuer
from .service import record
from .storage import (DATABASES, activate, active, atomic, home, iso, metadata, now,
                      readonly, validate_assets, writer)


class Incomplete(Exception):
    def __init__(self, message, **progress):
        super().__init__(message)
        self.progress = progress


def require_observations(day, expected, suspended, tables):
    """Never let stale values survive a partial revision via a SQLite COALESCE."""
    if not expected:
        raise Incomplete("在籍证券名录为空")
    suspended = expected & suspended
    quoted = set(tables["daily"])
    diff = quoted ^ (expected - suspended)
    if diff:
        raise Incomplete(f"{iso(day)} 报价与已确认停牌不符，共 {len(diff)} 只",
                         details=[", ".join(sorted(diff)[:8])], done=len(quoted & (expected - suspended)),
                         total=len(expected - suspended), unit="只报价")
    required = {
        "daily": ("日线", ("open", "high", "low", "close", "vol", "pre_close", "amount")),
        "daily_basic": ("股本与换手", ("total_mv", "free_share", "turnover_rate_f")),
        "adj_factor": ("复权因子", ("adj_factor",)),
        "moneyflow": ("大单资金", ("buy_lg_amount", "sell_lg_amount", "buy_elg_amount", "sell_elg_amount")),
        "stk_limit": ("涨跌停", ("up_limit", "down_limit")),
    }
    for api, (label, fields) in required.items():
        def valid(code):
            row = tables[api].get(code, {})
            if row.get("trade_date") != day or row.get("ts_code") != code:
                return False
            for field in fields:
                v = row.get(field)
                if type(v) not in (float, int) or not math.isfinite(v) or v < 0:
                    return False
                if v == 0 and field in {"adj_factor", "free_share", "total_mv", "pre_close", "close", "open", "high", "low"}:
                    return False
            return True
        bad = [code for code in quoted if not valid(code)]
        if bad:
            raise Incomplete(f"{iso(day)} {label}缺失或异常 {len(bad)} 只",
                             details=[", ".join(sorted(bad)[:8])], done=len(quoted)-len(bad),
                             total=len(quoted), unit="只" + label)


def check_official(days, sectors, provider, *, refresh=False):
    from ._engine import relative_returns as official
    if refresh:
        # Discard only candidate prices. An incomplete response must not be
        # patched over by the previous release's value for that same date.
        with official.cache() as db, db:
            db.executemany("DELETE FROM price WHERE day=?", [(d,) for d in days])
    # A registered issuer archive owns the whole SW series. Never combine
    # incomplete SW observations with TuShare or a constituent proxy.
    source = getattr(provider, "issuer_info", None)
    if source is not None:
        absent = official.benchmark_gaps(days, sectors)
        needed = sorted(d for d, codes in absent.items() if set(codes).intersection(sectors))
        if needed:
            try:
                with official.cache() as db:
                    issuer.refresh(db, needed, sectors, source)
            except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
                message = str(exc) if isinstance(exc, issuer.IncompleteIndex) else "申万指数原件读取或核验失败"
                raise Incomplete(message, details=["申万一级指数日报与各指数历史须同日、同代码、收盘一致"]) from None
            if any(set(v).intersection(sectors) for v in official.benchmark_gaps(days, sectors).values()):
                raise Incomplete("申万原始发布未覆盖全部应到收盘")
    missing, errors = official.complete_benchmarks(days, sectors, provider)
    if missing or errors:
        count = sum(map(len, missing.values()))
        total = (len(sectors) + 1) * len(days)
        details = [iso(d) + " · " + ", ".join(codes) for d, codes in sorted(missing.items(), reverse=True)]
        # Only return stable, locally generated messages. Never forward raw responses.
        reason = next((err for err in errors if err.startswith(("sw_daily ", "index_daily ")) and "权限不足" in err), None)
        if reason and "40203" in reason:
            api = reason.split()[0]
            reason = api + " 接口权限不足（TuShare 40203）"
        else:
            reason = "请检查申万和沪深 300 行情权限及来源覆盖"
        raise Incomplete(f"官方收盘缺 {count} 项，{reason}",
                         details=details, done=total-count, total=total, unit="项官方收盘")


def _clone_database(src, dest):
    # Our releases are sealed before publication. APFS can share unchanged
    # blocks while still giving the candidate its own independently writable file.
    wal = src.with_name(src.name + "-wal")
    if sys.platform == "darwin" and not (wal.exists() and wal.stat().st_size):
        clonefile = getattr(ctypes.CDLL(None), "clonefile", None)
        if clonefile and clonefile(os.fsencode(src), os.fsencode(dest), 0) == 0:
            return
    with closing(readonly(src)) as db, closing(sqlite3.connect(dest)) as clone:
        db.backup(clone, pages=8192)


def _prepare(root, stage):
    # A previous failed attempt is never a release. Only resume a completed copy
    # of this exact parent. Per-day saves and stock recalculation are idempotent.
    if stage.resolve() != stage or (stage / "state/tushare").resolve() != stage / "state/tushare":
        raise Incomplete("候选库目录未隔离")
    if stage.exists():
        folder = stage / "state/tushare"
        for name in DATABASES:
            path = folder / (name + ".sqlite")
            if path.is_symlink() or (path.is_file() and path.stat().st_nlink != 1):
                raise Incomplete("候选行情与原库未隔离")
        if (stage / "parent.json").read_text(encoding="utf8") == json.dumps(root.name):
            return
        raise Incomplete("候选库的父版本不符，已保留原行情")
    databases = [(root / "state/tushare" / (db + ".sqlite")) for db in DATABASES]
    required = sum(p.stat().st_size for p in databases if p.exists()) + 3 * 1024**3
    if shutil.disk_usage(home()).free < required:
        raise Incomplete("本地候选行情磁盘空间不足")
    stage.parent.mkdir(exist_ok=True)
    tmp = Path(tempfile.mkdtemp(dir=stage.parent, prefix="backup-"))
    try:
        folder = tmp / "state/tushare"
        folder.mkdir(parents=True)
        for src in databases:
            if not src.is_file():
                continue
            _clone_database(src, folder / src.name)
        atomic(tmp / "parent.json", root.name)
        tmp.rename(stage)
    finally:
        if tmp.exists():
            shutil.rmtree(tmp)


def _acquire(provider, days, target, *, recheck=False, manual=False):
    from ._engine import direct, history, relative_returns as official, store, sync
    with closing(store.connect()) as market, history.writer() as stocks:
        current = {code for code, in market.execute("SELECT id FROM sector WHERE level='L1'")}
        if not current:
            raise Incomplete("未取得原申万一级核对清单")
        marker = store.ROOT / "observations.json"
        held = coverage.held(marker, days)
        # Automatic permission retries probe the missing prices first. Never
        # re-run the whole roster and daily feeds every hour under a 40203.
        use_issuer = issuer.enabled()
        if held and not manual and not use_issuer:
            record("fetching", "重试缺失的官方收盘", targetDay=iso(target))
            try:
                check_official(days, current, provider)
            except Incomplete as exc:
                if "40203" in str(exc):
                    with official.cache() as db:
                        counts = coverage.official_counts(db, current, days)
                    try:
                        rows = [coverage.session(market, stocks, day, counts[day]) for day in days]
                    except ValueError:
                        pass  # Incomplete checkpoint: fetch and validate raw data again.
                    else:
                        coverage.save(marker, target, rows, waiting=True)
                        exc.progress["details"].insert(0, "个股日线、复权与资金已取到候选库，等待官方收盘")
                        raise
        # Starting a new pass invalidates prior counts before any source can change.
        # A probe can block this pass, but it can never authorize publication.
        marker.unlink(missing_ok=True)
        record("fetching", "核对证券名录和申万成分", targetDay=iso(target))
        if not direct.reference(market, stocks, provider, target, force_roster=True, recheck=recheck):
            raise Incomplete("历史证券简称待核")
        sectors = {code for code, in market.execute("SELECT id FROM sector WHERE level='L1'")}
        if not current.issubset(sectors):
            raise Incomplete("申万一级名录发生变动，待复核")
        if use_issuer:
            try:
                with official.cache() as db:
                    provider.issuer_info = issuer.install_history(db, target)
            except issuer.IncompleteIndex as exc:
                raise Incomplete(str(exc)) from None
        record("fetching", "检查官方基准", targetDay=iso(target))
        # The other feeds can be checked in isolation even if the index feed
        # is late. Compare official prices again before any subsequent release.
        pending = None
        try:
            check_official(days, sectors, provider, refresh=use_issuer or recheck or held)
        except Incomplete as exc:
            pending = exc
        with official.cache() as db:
            counts = coverage.official_counts(db, sectors, days)
        rows = []
        suspended = direct.suspension_lookup(provider)
        with stocks:
            stocks.executemany("INSERT OR IGNORE INTO schedule VALUES(?)", [(d,) for d in days])
        for index, day in enumerate(days):
            record("fetching", f"{iso(day)} 日线、股本、复权、资金与涨跌停",
                   targetDay=iso(target), done=index, total=len(days), unit="个交易日")
            tables = direct.get_day(provider, day)
            listed = {r[0] for r in stocks.execute("""SELECT code FROM instrument WHERE listed<=?
                AND (nullif(delisted,'') IS NULL OR delisted>?)""", (day, day))}
            require_observations(day, listed, suspended(day), tables)
            direct.save_day(market, stocks, day, tables, suspended)
            rows.append(coverage.session(market, stocks, day, counts[day]))
            coverage.save(marker, target, rows, waiting=bool(pending and day == target))
        # Keep each saved day and its dirty flags. A blocked release cannot
        # justify rebuilding thousands of long histories on every retry.
        if pending:
            pending.progress["details"].insert(0, "个股日线、复权与资金已取到候选库。补齐官方收盘后再重算和核验")
            raise pending
        history.calculate(stocks)
        start = store.meta(market, "dirty_from")
        if start:
            record("checking", "重算全 A 与行业活跃市值", targetDay=iso(target))
            with market:
                sync.aggregates(market, start)
                store.put(market, "dirty_from", None)
                store.put(market, "snapshot_dirty", True)
        return sectors


def _verify(days, sectors, provider, *, recheck=False):
    from ._engine import review, report_quality as quality
    target = days[-1]
    record("checking", "核对逐股报价、指标、行业归属与活跃市值", targetDay=iso(target))
    with review.reader() as db:
        db.execute("BEGIN")
        _, names, sessions, *_ = quality.inspect(db, target, days)
        if names != sectors:
            raise Incomplete("申万一级核对范围变更")
        findings = [iso(d) + " · " + "、".join(f"{k} {v}" for k,v in item["gaps"].items())
                    for d, item in sessions.items() if item["gaps"]]
        if findings:
            raise Incomplete("行情核验未通过", details=findings)
        dates = [r[0] for r in db.execute("""SELECT day FROM series
            WHERE id='ALL' AND day>=? ORDER BY day""", (days[0],))]
        if dates != days:
            raise Incomplete("全 A 行情与交易日历不一致")
    benchmarks = quality.comparison_dates(target, days)
    other_dates = sorted(set(benchmarks) - set(days))
    if other_dates and (recheck or getattr(provider, "issuer_info", None) is not None):
        for date in other_dates:
            check_official([date], sectors, provider, refresh=True)
    check_official(benchmarks, sectors, provider)
    if quality.revised_factor_days(days, provider):
        raise Incomplete("源端复权因子刚刚变更，须重新计算")
    result = dict(sessions=sessions, benchmarkDates=benchmarks, sectorCount=len(names))
    if getattr(provider, "issuer_info", None) is not None:
        if not provider.issuer_info["proofs"]:
            raise Incomplete("本次核验缺少申万原始发布核对记录")
        result["benchmarkSources"] = provider.issuer_info
    return result


def _seal(stage, parent, days, report):
    from ._engine import review, store, publish, rules
    target = days[-1]
    record("checking", "生成候选行情包", targetDay=iso(target))
    review.freeze_known()
    with closing(store.connect()) as db:
        rev = publish.publish(db)
    folder = stage / "state/tushare"
    for name in DATABASES:
        path = folder / (name + ".sqlite")
        if not path.is_file():
            continue
        with closing(sqlite3.connect(path)) as db:
            db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            db.execute("PRAGMA journal_mode=DELETE")
            if db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                raise Incomplete("候选行情库完整性校验失败")
    with closing(readonly(folder / "market.sqlite")) as market, closing(readonly(folder / "stocks.sqlite")) as stocks:
        epoch = metadata(market, stocks, rev)
        with closing(readonly(folder / "benchmarks.sqlite")) as index:
            sectors = {r[0] for r in market.execute("SELECT id FROM sector WHERE level='L1'")}
            counts = coverage.official_counts(index, sectors, days)
            if any(actual != required for actual, required in counts.values()):
                raise Incomplete("封存时官方收盘不完整")
            verified_rows = [coverage.session(market, stocks, d, counts[d]) for d in reversed(days)]
    parts = stage / "data/releases" / rev
    assets = validate_assets(parts)
    header = json.loads((parts / "catalog.js").read_text(encoding="utf8").split("=", 1)[1].strip().rstrip(";"))
    if (header["version"] != rev or header["days"][-1] != target or header["historyEpoch"] != epoch
            or header["days"][-len(days):] != days[-len(header["days"]):]):
        raise Incomplete("候选快照日期或批次不一致")
    moment = now().isoformat()
    atomic(folder / "report-quality.json", dict(report, day=target, status="ready", version=rev))
    manifest = dict(version=rev, parent=parent["version"], origin="TuShare", publishedAt=moment,
                    archiveDay=iso(target), verifiedDay=iso(target),
                    verifiedFrom=min(iso(days[0]), parent.get("verifiedFrom") or iso(days[0])),
                    historyEpoch=epoch, assets=assets, formula=rules.RULE_VERSION, verifiedSessions=verified_rows,
                    details=[f"已核对 {len(days)} 个交易日及官方收盘"])
    if report.get("benchmarkSources"):
        manifest["origin"] = "TuShare + " + issuer.SOURCE
        manifest["benchmarkSources"] = report["benchmarkSources"]
        manifest["details"].append(f"本次 {iso(days[0])} 至 {iso(target)} · 申万宏源研究日报与指数历史逐项核对，沪深 300 取自 TuShare")
        original = manifest["benchmarkSources"]
        if original.get("archiveMissingCount") and original.get("archiveLastGap"):
            manifest["details"].append(f"历史基准底库缺 {original['archiveMissingCount']} 项申万收盘，末次为 {iso(original['archiveLastGap'])}，未用其他价格填充")
    activate(stage, manifest)
    return rev


def _update(root, parent, provider, clock, *, recheck=False):
    from ._engine import direct, job_progress
    last = parent["archiveDay"]
    first = (dt.date.fromisoformat(last) - dt.timedelta(days=30)).strftime("%Y%m%d")
    today = clock.strftime("%Y%m%d")
    calendar = direct.trading_days(provider, first, today)
    days = [d for d in calendar if d < today or clock.hour >= 15]
    if last.replace("-", "") not in days:
        raise Incomplete("归档日与交易日历不一致")
    # Include every skipped date and the seven most recent sessions, so late
    # corrections and incorrect official valuations cannot pass as complete.
    start = min(len(days) - 7, days.index(last.replace("-", "")))
    if start < 0:
        raise Incomplete("收盘核验缺少连续七个交易日")
    days = days[start:]
    target = days[-1]
    stage = Path(os.environ["TRADING_MARKET_STAGE"])
    pending = stage / "recheck.json"
    manual = recheck
    recheck = recheck or pending.is_file()
    def finish(version, message):
        if today in calendar and clock.hour < 15:
            delay = (clock.replace(hour=15, minute=0, second=0) - clock).total_seconds()
            record("blocked", "今日尚未收盘，继续显示上次核验行情", targetDay=iso(today), delay=min(3600, delay))
        else:
            record("ready", message, version=version, targetDay=iso(target), delay=3600)

    # Do not materialise another multi-gigabyte release for the same session.
    if parent.get("verifiedDay") == iso(target) and not recheck:
        return finish(parent["version"], "收盘核验通过")
    job_progress.target = target
    if parent.get("benchmarkSources") and not issuer.enabled():
        raise Incomplete("缺少申万历史基准清单，请恢复本机行情来源目录")
    record("checking", "检查候选库", targetDay=iso(target))
    _prepare(root, stage)
    if recheck:
        atomic(pending, {"target": target})
    sectors = _acquire(provider, days, target, recheck=recheck, manual=manual)
    report = _verify(days, sectors, provider, recheck=recheck)
    if parent.get("verifiedDay") == iso(target):
        from ._engine import store
        with closing(readonly(store.DB)) as market:
            unchanged = (not store.meta(market, "snapshot_dirty")
                         and store.meta(market, "published_version") == parent["version"])
        if unchanged:
            with closing(readonly(store.STATE / "benchmarks.sqlite")) as candidate, closing(
                    readonly(root / "state/tushare/benchmarks.sqlite")) as old:
                sql = "SELECT day,code,close FROM price ORDER BY day,code"
                unchanged = candidate.execute(sql).fetchall() == old.execute(sql).fetchall()
        if unchanged:
            pending.unlink(missing_ok=True)
            return finish(parent["version"], "已复核，行情没有变化")
    rev = _seal(stage, parent, days, report)
    finish(rev, "收盘核验通过")


def _locked(recheck=False):
    root, parent, fallback = active()
    if fallback:
        record("failed", "发布指针异常，已保留上一版", delay=900)
        return
    if not root:
        record("empty", "暂无本机行情，先导入历史归档", delay=900,
               details=["运行 python3 -m market_pipeline import <旧行情目录>"])
        return
    if not (os.environ.get("TUSHARE_TOKEN") or (home() / "tushare.key").is_file()):
        record("blocked", "数据未齐 · 交易日历待核", delay=900,
               details=["尚未配置独立行情密钥。双击项目内的「配置行情.command」，在本机输入 TuShare Token 后重新检查，也可设置 TUSHARE_TOKEN 环境变量。"])
        return
    stage = home() / "staging" / ("next-" + root.name)
    os.environ["TRADING_MARKET_STAGE"] = str(stage)
    from ._engine import job_progress, sync, store
    if store.ROOT != stage:
        raise ValueError("行情写入目录未隔离")
    job_progress.target = None
    record("checking", "正在核对交易日历")
    try:
        _update(root, parent, sync.Provider(), now(), recheck=recheck)
    except Incomplete as exc:
        record("blocked", "数据未齐 · " + str(exc), targetDay=iso(job_progress.target) if job_progress.target else None,
               delay=3600 if "40203" in str(exc) else 300, **exc.progress)
    except sync.ProviderError as exc:
        reason = "源端网络或限流" if isinstance(exc, sync.TransientProviderError) else "数据源权限或返回内容异常"
        record("failed", "数据未齐 · " + reason, targetDay=iso(job_progress.target) if job_progress.target else None,
               delay=300, details=["检查 TuShare 行情权限和连接后重试"])


def run(*, recheck=False):
    try:
        with writer():
            try:
                _locked(recheck)
            except (OSError, sqlite3.Error, ValueError, KeyError, TypeError, RuntimeError):
                record("failed", "行情核验异常，保留原版", delay=300)
    except BlockingIOError:
        return

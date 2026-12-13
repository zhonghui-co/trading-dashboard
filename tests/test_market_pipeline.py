"""Independent market tests never use a live service or the user's archives."""
import contextlib
import datetime as dt
import hashlib
import json
import os
import sqlite3
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import market_pipeline
from market_pipeline import coverage, importer, service, storage, worker

CODE = "000001.SZ"
DAYS = [(dt.date(2023, 1, 1) + dt.timedelta(days=i)).strftime("%Y%m%d") for i in range(120)]
REV = DAYS[-1] + "-12345678"


class FakeSource:
    missing = None
    duplicate = False
    factor = 1.0

    def fetch(self, api, fields, **params):
        day = params.get("trade_date", params.get("start_date"))
        if self.missing == (api, day):
            return []
        if api == "suspend_d":
            return []
        if api in ("index_daily", "sw_daily"):
            return [dict(ts_code="000300.SH" if api == "index_daily" else "801010.SI",
                         trade_date=day, close=100.)]
        row = dict(ts_code=CODE, trade_date=day, open=5., high=6., low=4., close=5., vol=10000.,
                   pre_close=5., amount=5000., adj_factor=self.factor, total_mv=240000., free_share=1000.,
                   turnover_rate_f=10., buy_lg_amount=1000., sell_lg_amount=0., buy_elg_amount=0.,
                   sell_elg_amount=0., up_limit=5.5, down_limit=4.5)
        return [{f: row[f] for f in fields.split(",")}] * (2 if self.duplicate else 1)


class MarketTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.scratch = tempfile.TemporaryDirectory()
        cls.stage = Path(cls.scratch.name) / "staging" / "candidate"
        cls.environment = patch.dict(os.environ, {"TRADING_MARKET_STAGE": str(cls.stage),
            "TUSHARE_TOKEN": "", "TRADING_MARKET_HOME": cls.scratch.name})
        cls.environment.start()
        cls.addClassCleanup(cls.scratch.cleanup)
        cls.addClassCleanup(cls.environment.stop)
        from market_pipeline._engine import store
        # Never run a write test against a module bound to any non-test path.
        if store.ROOT != cls.stage:
            raise AssertionError("test engine path isolation failed")

    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        env = patch.dict(os.environ, {"TRADING_MARKET_HOME": scratch.name})
        env.start()
        self.addCleanup(env.stop)

    def seed(self, rev=REV):
        stage = self.root / ("stage-" + rev)
        folder = stage / "state/tushare"
        folder.mkdir(parents=True)
        (folder / "market.sqlite").touch()
        (folder / "stocks.sqlite").touch()
        assets = stage / "data/releases" / rev
        assets.mkdir(parents=True)
        (assets / "catalog.js").touch()
        (stage / "data/current.js").write_text(f'window.TRelease="{rev}";\n')
        return storage.activate(stage, dict(version=rev, archiveDay=storage.iso(rev[:8]), verifiedDay=None))

    def test_sw_permission_failure_exposes_only_code_and_missing_prices(self):
        missing = {DAYS[-1]: ["801010.SI", "801030.SI"]}
        errors = ["sw_daily 接口权限不足（TuShare 40203）敏感响应"]
        with patch("market_pipeline._engine.relative_returns.complete_benchmarks", return_value=(missing, errors)):
            with self.assertRaises(worker.Incomplete) as failure:
                worker.check_official([DAYS[-1]], missing[DAYS[-1]], FakeSource())
        self.assertIn("sw_daily 接口权限不足（TuShare 40203）", str(failure.exception))
        self.assertNotIn("敏感响应", str(failure.exception))
        progress = failure.exception.progress
        self.assertEqual((progress["done"], progress["total"]), (1, 3))
        self.assertEqual(progress["details"], [storage.iso(DAYS[-1]) + " · 801010.SI, 801030.SI"])

    def test_incomplete_issuer_cannot_fall_through_to_a_different_sw_feed(self):
        missing = {DAYS[-1]: ["801010.SI"]}
        source = FakeSource()
        source.issuer_info = {"proofs": []}
        with patch("market_pipeline._engine.relative_returns.benchmark_gaps", return_value=missing), \
                patch("market_pipeline._engine.relative_returns.cache"), \
                patch("market_pipeline.issuer.refresh") as refresh, \
                patch("market_pipeline._engine.relative_returns.complete_benchmarks") as other:
            for error in (None, OSError("raw response")):
                refresh.side_effect = error
                with self.assertRaises(worker.Incomplete) as failure:
                    worker.check_official([DAYS[-1]], missing[DAYS[-1]], source)
                self.assertNotIn("raw response", str(failure.exception))
            other.assert_not_called()

    def test_local_configuration_excludes_status_and_can_cancel(self):
        from market_pipeline.configure import configure
        import io
        with patch("getpass.getpass", side_effect=["example-test-value", ""]), contextlib.redirect_stdout(io.StringIO()) as out:
            configure()
            configure()
        key = self.root / "tushare.key"
        self.assertEqual(key.read_text(), "example-test-value")
        self.assertEqual(key.stat().st_mode & 0o777, 0o600)
        self.assertNotIn("example-test-value", json.dumps(market_pipeline.status()) + out.getvalue())

    def test_empty_and_no_token(self):
        worker.run()
        self.assertEqual(market_pipeline.status()["stage"], "empty")
        self.seed()
        worker.run()
        result = market_pipeline.status()
        self.assertIsNone(result["verifiedDay"])
        self.assertIsNone(result["targetDay"])
        self.assertIn("日历待核", result["message"])
        self.assertIn("TUSHARE_TOKEN", result["details"][0])

    def test_rollback_and_interruption(self):
        older = self.seed()
        newer = self.seed(DAYS[-1] + "-12345679")
        self.assertEqual(market_pipeline.current_root(), newer)
        (self.root / "current.json").write_text("corrupt")
        self.assertEqual(market_pipeline.current_root(), older)
        self.assertEqual(market_pipeline.status()["stage"], "failed")

    def test_replay_follows_verified_ancestry_not_unpublished_directories(self):
        oldest = self.seed()
        middle = self.seed(DAYS[-1] + "-12345679")
        newest = self.seed(DAYS[-1] + "-12345680")
        self.assertEqual(market_pipeline.release_root(oldest.name), oldest)
        self.assertEqual(market_pipeline.release_root(middle.name), middle)
        self.assertEqual(market_pipeline.release_root(newest.name), newest)
        self.assertIsNone(market_pipeline.release_root("../staging/" + REV))
        self.assertIsNone(market_pipeline.release_root(None))
        # Simulate rollback after an interrupted pointer update.
        (self.root / "current.json").write_bytes((self.root / "previous.json").read_bytes())
        self.assertIsNone(market_pipeline.release_root(newest.name))
        self.assertEqual(market_pipeline.release_root(oldest.name), oldest)
        (oldest / "manifest.json").write_text("{}")
        self.assertIsNone(market_pipeline.release_root(oldest.name))

    def test_writer_and_stale_job(self):
        with storage.writer():
            service.record("fetching", "working")
            worker.run()
            self.assertTrue(market_pipeline.status()["running"])
        self.assertFalse(market_pipeline.status()["running"])
        self.assertEqual(market_pipeline.status()["stage"], "failed")

    def test_swapped_quote_or_unconfirmed_suspension(self):
        from market_pipeline._engine import direct
        day = DAYS[-1]
        tables = direct.get_day(FakeSource(), day)
        for expected, suspended in (({"000002.SZ"}, set()), ({CODE}, {CODE}), ({CODE, "000002.SZ"}, set())):
            with self.assertRaisesRegex(worker.Incomplete, "停牌"):
                worker.require_observations(day, expected, suspended, tables)
        worker.require_observations(day, {CODE, "000002.SZ"}, {"000002.SZ"}, tables)

    def test_duplicates_and_missing_flow(self):
        from market_pipeline._engine import direct, sync
        source = FakeSource()
        source.duplicate = True
        with self.assertRaisesRegex(sync.ProviderError, "重复证券"):
            direct.get_day(source, DAYS[-1])
        source.duplicate = False
        source.missing = "moneyflow", DAYS[-1]
        tables = direct.get_day(source, DAYS[-1])
        with self.assertRaisesRegex(worker.Incomplete, "资金") as exc:
            worker.require_observations(DAYS[-1], {CODE}, set(), tables)
        self.assertEqual(exc.exception.progress["done"], 0)

    def test_calendar_rejects_duplicate_or_missing_dates(self):
        from market_pipeline._engine import direct, sync
        source = FakeSource()
        source.fetch = lambda *a, **k: [dict(cal_date=DAYS[0], is_open="1")] * 2
        with self.assertRaisesRegex(sync.ProviderError, "交易日历"):
            direct.trading_days(source, DAYS[0], DAYS[1])

    def test_weekend_and_intraday_do_not_advance_or_rebuild(self):
        from market_pipeline._engine import direct
        rev = "20261211-1234abcd"
        day = "2026-12-11"
        root = self.seed(rev)
        parent = dict(version=rev, archiveDay=day, verifiedDay=day)
        days = ["20261203","20261204","20261207","20261208","20261209","20261210","20261211"]
        with patch.object(direct, "trading_days", return_value=days), patch.object(worker, "_prepare") as prepare:
            worker._update(root, parent, None, dt.datetime(2026,12,13,17))
            prepare.assert_not_called()
            job = json.loads((self.root / "job.json").read_text())
            self.assertEqual((job["stage"], job["targetDay"]), ("ready", day))
            days.append("20261214")
            worker._update(root, parent, None, dt.datetime(2026,12,14,14))
            prepare.assert_not_called()
            job = json.loads((self.root / "job.json").read_text())
            self.assertEqual((job["stage"], job["targetDay"]), ("blocked", "2026-12-14"))

    def test_catching_up_during_trading_does_not_make_today_ready(self):
        from market_pipeline._engine import direct
        days = ["20261203","20261204","20261207","20261208","20261209","20261210","20261211","20261214"]
        with patch.object(direct, "trading_days", return_value=days), patch.object(worker, "_prepare"), \
                patch.object(worker, "_acquire"), patch.object(worker, "_verify"), \
                patch.object(worker, "_seal",return_value="20261211-12345678"):
            worker._update(None, {"archiveDay":"2026-12-10"}, None, dt.datetime(2026,12,14,14))
            job = json.loads((self.root / "job.json").read_text())
            self.assertEqual((job["stage"], job["targetDay"]), ("blocked", "2026-12-14"))

    def test_skipped_sessions_all_enter_audit(self):
        from market_pipeline._engine import direct
        first = "2026-12-01"
        parent = dict(archiveDay=first, verifiedDay=first)
        days = ["20261201","20261202","20261203","20261204","20261207",
                "20261208","20261209","20261210","20261211"]
        with patch.object(direct, "trading_days", return_value=days), patch.object(worker, "_prepare"), \
                patch.object(worker, "_acquire", side_effect=worker.Incomplete("stop")) as acquire:
            with self.assertRaises(worker.Incomplete):
                worker._update(None, parent, None, dt.datetime(2026,12,13,17))
            self.assertEqual(acquire.call_args.args[1], days)

    def test_missing_sector_is_rejected_before_cached_names_can_mask_it(self):
        from market_pipeline._engine import sync
        source = FakeSource()
        def classify(api, fields, level, **kw):
            return [{"level":level, "industry_code":level, "index_code":level + ".SI"}]
        source.fetch = classify
        with contextlib.closing(sqlite3.connect(":memory:")) as db:
            db.execute("CREATE TABLE sector(id TEXT,level TEXT)")
            db.execute("INSERT INTO sector VALUES('missing.SI','L2')")
            with self.assertRaisesRegex(sync.ProviderError, "分类漏返"):
                sync.refresh_members(db, source, DAYS[-1])

    def test_candidate_is_not_a_hardlink(self):
        original = self.root / "source.sqlite"
        copy = self.root / "copy.sqlite"
        with contextlib.closing(sqlite3.connect(original)) as db, db:
            db.execute("CREATE TABLE sample(n INTEGER)")
            db.execute("INSERT INTO sample VALUES (7)")
        worker._clone_database(original, copy)
        with contextlib.closing(sqlite3.connect(copy)) as db, db:
            db.execute("UPDATE sample SET n=8")
        with contextlib.closing(storage.readonly(original)) as db:
            self.assertEqual(db.execute("SELECT n FROM sample").fetchone(), (7,))
        self.assertFalse(copy.samefile(original))

    def test_reject_unlisted_or_tampered_chart(self):
        folder = self.root / "assets"
        folder.mkdir()
        hashes = {}
        for name in ("catalog", "L1", "L2", "L3", "ALL", "scanner", "s0"):
            path = folder / (name + ".js")
            path.write_bytes(b"chart")
            hashes[path.name] = hashlib.sha256(b"chart").hexdigest()
        storage.atomic(folder / "checksums.json", hashes)
        self.assertEqual(storage.validate_assets(folder)["count"], 7)
        (folder / "s0.js").write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError, "校验摘要"):
            storage.validate_assets(folder)

    def test_scheduler_clock_damage_does_not_terminate_retries(self):
        for stamp in (None, "", "not-a-date", 2, "2026-12-08T00:00:00"):
            self.assertEqual(service._next_delay(stamp), 60)
        self.assertEqual(service._next_delay("2020-01-01T00:00:00+08:00"), 30)
        self.assertEqual(service._next_delay("2080-01-01T00:00:00+08:00"), 3600)

    def test_existing_counts_only_use_completed_indexed_day_checkpoints(self):
        self.seed()
        stage = storage.home() / "staging" / ("next-" + REV)
        folder = stage / "state/tushare"
        folder.mkdir(parents=True)
        storage.atomic(stage / "parent.json", REV)
        storage.atomic(stage / "observations.json", DAYS[-1:])
        with contextlib.closing(sqlite3.connect(folder/"market.sqlite")) as m:
            m.executescript("""
                CREATE TABLE sector(id,level);
                INSERT INTO sector VALUES('801010.SI','L1'),('801020.SI','L2');
                CREATE TABLE quote_coverage(day,expected,quoted,suspended,missing,status);
                CREATE TABLE availability(day,flow_status);
            """)
            with m:
                m.execute("INSERT INTO quote_coverage VALUES(?,3,2,1,0,'verified')", (DAYS[-1],))
                m.execute("INSERT INTO availability VALUES(?,'已返回')", (DAYS[-1],))
        with contextlib.closing(sqlite3.connect(folder/"stocks.sqlite")) as s, s:
            s.execute("CREATE TABLE daily_sync(day,quotes,factors)")
            s.execute("INSERT INTO daily_sync VALUES(?,2,2)", (DAYS[-1],))
        with contextlib.closing(sqlite3.connect(folder/"benchmarks.sqlite")) as b, b:
            b.execute("CREATE TABLE price(day,code,close)")
            for code in ("000300.SH","801020.SI","812345.SI"):
                b.execute("INSERT INTO price VALUES(?,?,1.0)", (DAYS[-1], code))
        day = storage.iso(DAYS[-1])
        service.record("blocked", "基准待齐", targetDay=day)
        self.assertEqual(market_pipeline.status()["sessions"], [
            dict(day=day, listed=3, quotes=2, suspended=1, factors=2, flows=2, benchmarks=1, benchmarkTarget=2)])
        with patch("market_pipeline.coverage.sqlite3.connect", side_effect=AssertionError("re-open")):
            self.assertEqual(market_pipeline.status()["sessions"][0]["quotes"], 2)
        # An incomplete old WAL cannot be read as a recent checkpoint.
        wal = folder / "market.sqlite-wal"
        wal.write_bytes(b"partial")
        self.assertFalse(market_pipeline.status()["sessions"])
        wal.unlink()
        with contextlib.closing(sqlite3.connect(folder/"stocks.sqlite")) as s, s:
            s.execute("UPDATE daily_sync SET factors=0")
        self.assertFalse(market_pipeline.status()["sessions"])

    def test_candidate_rows_are_filtered_by_parent_window_and_allowed_fields(self):
        self.seed()
        stage = storage.home() / "staging" / ("next-" + REV)
        storage.atomic(stage / "parent.json", REV)
        marker = stage / "observations.json"
        rows = [dict(day=storage.iso(d), quotes=1, factors=1, listed=1, suspended=0, flows=1, benchmarks=1,
                     benchmarkTarget=2, diagnostic="private") for d in DAYS[-2:]]
        coverage.save(marker, DAYS[-1], rows)
        service.record("blocked", "基准待齐", targetDay=storage.iso(DAYS[-1]))
        public = market_pipeline.status()
        self.assertEqual([r["day"] for r in public["sessions"]], [r["day"] for r in reversed(rows)])
        self.assertNotIn("private", json.dumps(public))
        self.assertIsNone(public["verifiedDay"])
        self.assertFalse(coverage.held(marker, DAYS[-2:]))
        coverage.save(marker, DAYS[-1], rows, waiting=True)
        self.assertTrue(coverage.held(marker, DAYS[-2:]))
        self.assertFalse(coverage.held(marker, DAYS[-3:]))
        storage.atomic(stage / "parent.json", "other")
        self.assertFalse(market_pipeline.status()["sessions"])
        storage.atomic(stage / "parent.json", REV)
        for bad in (dict(benchmarks=3),dict(suspended=1),dict(flows=-1),dict(factors=True)):
            coverage.save(marker, DAYS[-1], [dict(rows[1], **bad)])
            self.assertFalse(market_pipeline.status()["sessions"])
        coverage.save(marker, DAYS[-1], rows)
        service.record("blocked", "次日", targetDay="2026-12-15")
        self.assertFalse(market_pipeline.status()["sessions"])
        marker.write_text("corrupt")
        self.assertFalse(coverage.held(marker, DAYS[-2:]))

    def test_permission_retry_only_requests_official_until_full_recheck(self):
        from market_pipeline._engine import direct, history, store, sync
        self.seed()
        stage = storage.home() / "staging" / ("next-" + REV)
        folder = stage / "state/tushare"
        folder.mkdir(parents=True)
        storage.atomic(stage / "parent.json", REV)
        mpath, spath = folder/"market.sqlite", folder/"stocks.sqlite"
        with contextlib.closing(store.connect(mpath)) as market, history.writer(spath) as stocks, market, stocks:
            market.execute("INSERT INTO sector VALUES('801010.SI','行业','L1',NULL)")
            stocks.execute("INSERT INTO instrument VALUES(?,?,?,NULL,'L')", (CODE,"甲",DAYS[0]))
        connect, writer = store.connect, history.writer
        source = FakeSource()
        fetch = source.fetch
        calls = []
        def blocked(api, *args, **kw):
            calls.append(api)
            if api == "sw_daily":
                raise sync.ProviderError("sw_daily 接口权限不足（TuShare 40203）")
            return fetch(api, *args, **kw)
        source.fetch = blocked
        days, target = DAYS[-7:], DAYS[-1]
        with patch.object(store, "ROOT", stage), patch.object(store, "STATE", folder), \
                patch.object(store, "connect", side_effect=lambda:connect(mpath)), \
                patch.object(history, "writer", side_effect=lambda:writer(spath)), \
                patch.object(direct, "reference", return_value=True) as reference, \
                patch.object(history, "calculate") as calculate, patch.object(sync, "aggregates"):
            with self.assertRaisesRegex(worker.Incomplete, "40203"):
                worker._acquire(source, days, target)
            self.assertEqual(calls.count("daily"), 7)
            self.assertEqual(len(market_pipeline.status()["sessions"]), 7)
            with self.assertRaisesRegex(worker.Incomplete, "40203"):
                worker._acquire(source, days, target, recheck=True)
            self.assertEqual(calls.count("daily"), 7)
            self.assertEqual(calls.count("sw_daily"), 2)
            reference.assert_called_once()
            calculate.assert_not_called()
            source.fetch = fetch
            source.missing = "moneyflow", days[2]
            with self.assertRaisesRegex(worker.Incomplete, "大单资金"):
                worker._acquire(source, days, target)
            self.assertEqual(len(market_pipeline.status()["sessions"]), 2)
            calculate.assert_not_called()
            source.missing = None
            worker._acquire(source, days, target)
            calculate.assert_called_once()
            self.assertEqual(market_pipeline.status()["sessions"][0]["benchmarks"], 2)
            self.assertEqual(market_pipeline.current_root().name, REV)
            self.assertIsNone(market_pipeline.status()["verifiedDay"])

    def test_stale_parent_and_interrupted_switch_leave_only_old_release(self):
        previous = self.seed()
        newer = DAYS[-1]+"-321abcde"
        with patch.object(storage, "activate", side_effect=lambda stage, manifest:stage):
            stage = self.seed(newer)
        manifest = dict(version=newer, archiveDay=storage.iso(DAYS[-1]))
        with self.assertRaisesRegex(ValueError, "父版本"):
            storage.activate(stage, dict(manifest,parent="stale"))
        persist = storage.atomic
        def interrupted(path, data):
            if path.name == "current.json":
                raise OSError("simulated interrupted write")
            persist(path, data)
        with patch.object(storage, "atomic", side_effect=interrupted):
            with self.assertRaises(OSError):
                storage.activate(stage, dict(manifest,parent=REV))
        self.assertEqual(market_pipeline.current_root(), previous)
        self.assertIsNone(market_pipeline.release_root(newer))

    def test_full_candidate_repair_and_reimport(self):
        """Real SQLite updates, physical snapshots and admission, miniature synthetic market."""
        from market_pipeline._engine import direct, history, store
        stage = self.stage
        with contextlib.closing(store.connect()) as market, history.writer() as stocks, market, stocks:
            market.execute("INSERT INTO stock VALUES(?,?)", (CODE, "甲"))
            stocks.execute("INSERT INTO instrument VALUES(?,?,?,NULL,'L')", (CODE, "甲", DAYS[0]))
            for index, sid in enumerate(("801010.SI", "801020.SI", "801030.SI"), 1):
                market.execute("INSERT INTO sector VALUES(?,?,?,NULL)", (sid,"行业",f"L{index}"))
                market.execute("INSERT INTO member VALUES(?,?,?,?)",(CODE,sid,DAYS[0],"99999999"))
            store.put(market, "master_digest", "stock-list")
            history.setinfo(stocks, "master_digest", "stock-list")
            for day in DAYS[:-7]:
                direct.save_day(market, stocks, day, direct.get_day(FakeSource(), day))

        source = FakeSource()
        source.missing = "sw_daily", DAYS[-1]
        with patch.object(direct, "reference", return_value=True):
            with self.assertRaisesRegex(worker.Incomplete, "官方收盘缺 1 项"):
                worker._acquire(source, DAYS[-7:], DAYS[-1])
            self.assertIsNone(market_pipeline.current_root())
            source.missing = "moneyflow", DAYS[-1]
            with self.assertRaisesRegex(worker.Incomplete, "大单资金"):
                worker._acquire(source, DAYS[-7:], DAYS[-1])
            self.assertIsNone(market_pipeline.current_root())
            source.missing = "sw_daily", DAYS[-1]
            with self.assertRaisesRegex(worker.Incomplete, "官方收盘缺 1 项"):
                worker._acquire(source, DAYS[-7:], DAYS[-1], recheck=True)
            source.missing = None
            sectors = worker._acquire(source, DAYS[-7:], DAYS[-1])
        source.factor = 2
        with self.assertRaisesRegex(worker.Incomplete, "因子"):
            worker._verify(DAYS[-7:], sectors, source)
        source.factor = 1
        with contextlib.closing(store.connect()) as market, market:
            market.execute("INSERT INTO sector VALUES('other','行业二','L2',NULL)")
            market.execute("INSERT INTO member VALUES(?,'other',?,'99999999')",(CODE,DAYS[-1]))
        with self.assertRaisesRegex(worker.Incomplete, "行情核验未通过"):
            worker._verify(DAYS[-7:], sectors, source)
        with contextlib.closing(store.connect()) as market, market:
            market.execute("DELETE FROM sector WHERE id='other'")
            market.execute("DELETE FROM member WHERE sector='other'")
        report = worker._verify(DAYS[-7:], sectors, source)
        self.assertIsNone(market_pipeline.current_root())
        release = worker._seal(stage, dict(version=REV), DAYS[-7:], report)
        root = market_pipeline.current_root()
        self.assertEqual(root.name, release)
        self.assertEqual(market_pipeline.status()["verifiedDay"], storage.iso(DAYS[-1]))
        self.assertEqual(market_pipeline.status()["verifiedFrom"], storage.iso(DAYS[-7]))
        service.record("ready","已核验",targetDay=storage.iso(DAYS[-1]),version=release)
        rows = market_pipeline.status()["sessions"]
        self.assertEqual([r["day"] for r in rows], [storage.iso(day) for day in reversed(DAYS[-7:])])
        self.assertTrue(all(r["benchmarks"] == r["benchmarkTarget"] == 2 for r in rows))
        (root / "tushare.key").write_text("excluded")
        (root / "personal.sqlite").touch()
        with patch.dict(os.environ, {"TRADING_MARKET_HOME": str(self.root / "another")}):
            imported = importer.import_history(root)
            self.assertNotEqual(root, imported)
            self.assertFalse((imported / "tushare.key").exists())
            self.assertFalse((imported / "personal.sqlite").exists())
            self.assertIsNone(market_pipeline.status()["verifiedDay"])
            self.assertEqual(json.loads((imported / "manifest.json").read_text())["stats"]["quotes"], len(DAYS))
            self.assertEqual(importer.import_history(root), imported)


if __name__ == "__main__":
    unittest.main()

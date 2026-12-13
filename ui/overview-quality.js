// The overview only reads a published snapshot. A background refresh may be
// collecting a different session, even while the price archive stays usable.
(function (root) {
  "use strict";
  const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value);
  const count = value => Number.isInteger(value) && value >= 0;
  const ratio = (n, d) => count(n) && count(d) ? n + "/" + d : "—";
  const blocked = (headline, detail) => ({ok:false, headline, detail, checks:[]});
  const close = bar => Number.isFinite(bar?.[3]) && bar[3] > 0;
  const counts = {listed:"在籍",quotes:"报价",suspended:"停牌",factors:"复权",flows:"资金",
    benchmarks:"基准",benchmarkTarget:"基准应到数"};

  function check(job, snap, interval, mode = "volume") {
    if (!job || job.stage === "offline") return blocked("行情状态未连接", "请打开顶栏数据状态重新检查");
    if (!snap || !interval) return blocked("等待读取行情", job.message || "检查复盘日与统计区间");
    const {day, level, version, days, sectors, quoteCoverage:q, flowSummary:flow} = snap;
    const target = date(job.targetDay) ? job.targetDay : null;
    const ready = job.stage === "ready" && target && job.verifiedDay === target && !job.running;
    if (!date(day) || snap.feed !== "native" || snap.verified !== true || snap.partial)
      return blocked("复盘日未完整核验", "总览仅开放已核验的本机行情，历史回放请切至行情");
    if (!job.version || !date(job.verifiedDay) || job.stage === "empty" || !job.stage)
      return blocked("暂无已核验行情", job.message || "请查看顶栏数据状态");
    if (day > job.verifiedDay || (target && (day > target || (day === target && !ready))))
      return blocked(day + " 尚未核验", "最近已核验 " + job.verifiedDay + "，请查看顶栏进度");
    const pinned = version !== job.version;
    if (!version || interval.version !== version || snap.versions?.stocks !== version ||
        snap.versions?.[mode] !== version || (pinned && day === job.verifiedDay))
      return blocked("行情版本不一致", "请重新载入同一发布版的行情与区间");
    if ((!pinned && date(job.verifiedFrom) && day < job.verifiedFrom) ||
        !["L1", "L2"].includes(level) || interval.level !== level || interval.day !== day)
      return blocked("行情范围不一致", "请核对已核验日期和申万行业层级");

    // status.sessions can be an unpublished candidate. A pinned history must
    // supply its own evidence and must never borrow the current release's counts.
    const published = !pinned && ready && Array.isArray(job.sessions)
      ? job.sessions.find(row => row?.day === day) : null;
    const row = snap.verifiedSession ?? published;
    if (row?.day !== day || !q) return blocked(day + " 缺核验明细", "无当日已发布的完整性记录");
    const mismatch = published && Object.keys(counts).find(key => row[key] !== published[key]);
    if (mismatch) return blocked(counts[mismatch] + "核验明细不一致", "请重新检查已发布的当日记录");

    // The comparison may start before verifiedFrom. Missing historical prices
    // stay null in interval.stocks and are not missing current-day quotes.
    const first = Array.isArray(days) ? days.indexOf(interval.start) : -1;
    const last = Array.isArray(days) ? days.indexOf(interval.end) : -1;
    const market = snap.market?.[mode];
    if (!["volume","chips"].includes(mode) || first < 0 || first > last || interval.end > day || days.at(-1) !== day ||
        market?.length !== days.length || ![first, last, days.length-1].every(i => close(market[i])))
      return blocked("全 A 区间数据不完整", "请核对复盘日、起止日和活跃市值口径");
    if (!Array.isArray(sectors) || !sectors.length || !interval.sectors || !interval.stocks)
      return blocked("缺少行业或个股明细", "请重新载入复盘日");

    const codes = new Set(), industries = new Set();
    let flows = 0, mismatchedFlow = false;
    for (const s of sectors) {
      if (!s?.id || !Array.isArray(s.stocks)) return blocked("行业成分缺失", "请重新载入复盘日");
      const coverage = interval.coverage?.[s.id];
      const comparable = count(coverage?.valid) && count(s.members) && coverage.members === s.members &&
        coverage.valid <= s.members && (coverage.valid ? Number.isFinite(interval.sectors[s.id]) : interval.sectors[s.id] === null);
      if (comparable && s[mode]?.length === days.length && close(s[mode].at(-1))) industries.add(s.id);
      let reported = 0;
      for (const x of s.stocks) {
        if (!x?.code || codes.has(x.code) || !Object.hasOwn(interval.stocks,x.code))
          return blocked("个股名单不一致", "请核对行业成分与区间明细");
        if (!Number.isFinite(x.close) || x.close <= 0)
          return blocked("个股报价缺失", day + " · " + x.code + " 缺有效收盘价");
        codes.add(x.code);
        if (Number.isFinite(x.flow)) reported++;
      }
      if (s.flowCount !== reported || s.flowIncomplete) mismatchedFlow = true;
      flows += reported;
    }
    const checks = [];
    const add = (label, value, ok) => checks.push({label, value, ok:!!ok});
    const {quoted, suspended, expected} = q;
    add("报价", ratio(quoted,expected), q.status === "verified" && q.missing === 0 && count(quoted) &&
      quoted > 0 && row.quotes === quoted && count(expected) && row.listed === expected);
    add("停牌", count(suspended) ? String(suspended) : "—",
      count(suspended) && row.suspended === suspended && quoted + suspended === expected);
    add("资金", ratio(flow?.flowCount,quoted),
      flow?.flowCount === quoted && row.flows === quoted && flows === quoted && !mismatchedFlow);
    add("复权", ratio(row.factors,quoted), row.factors === quoted && count(quoted));
    add("基准", ratio(row.benchmarks,row.benchmarkTarget),
      count(row.benchmarks) && row.benchmarks > 0 && row.benchmarks === row.benchmarkTarget);
    add(level === "L1" ? "申万一级" : "申万二级", ratio(industries.size,Object.keys(interval.sectors).length),
      industries.size === sectors.length && industries.size === Object.keys(interval.sectors).length && codes.size === quoted);
    const bad = checks.filter(x => !x.ok);
    const headline = day + (bad.length ? " 数据未齐" : " 已核验");
    const detail = bad.length ? bad.map(x => x.label).join("、") + "未通过，暂停总览" :
      [!ready ? (target ? "目标日 " + target + " 待核" : "目标日待核") :
        day !== target ? "最新已核验 " + target : "", pinned ? "固定版本 " + version : ""]
        .filter(Boolean).join(" · ");
    return {ok:!bad.length, headline, detail, checks};
  }
  if (typeof module === "object") module.exports = {check};
  else root.OverviewQuality = {check};
})(globalThis);

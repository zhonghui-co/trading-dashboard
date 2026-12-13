"""只用仓库内的课程、研读索引及录像盘点重建资料目录。"""
import json
import re
from datetime import date
from pathlib import Path


HERE = Path(__file__).resolve().parent
ROOT = HERE
ASSETS = ROOT / "course-assets"


def relative(path):
    return path.relative_to(ROOT).as_posix()


def build():
    index = (ASSETS / "课程研读索引.md").read_text(encoding="utf-8")
    index_rows = dict()
    for title, path, summary in re.findall(
        r"^\| \d\d\.\d\d \| \[(.+?)\]\(<(.+?)>\) \| (.+?) \|", index, re.M
    ):
        index_rows[Path(path).stem] = (title, summary)
    sessions = []
    # 录像由仓库外的原始资料库保管。保留盘点中尚待转录的课次。
    recordings = json.loads((HERE / "recordings.json").read_text(encoding="utf-8"))
    by_day = {day: {} for day in recordings}
    for folder, kind in [(ASSETS / "逐字稿", "transcript"), (ASSETS / "去水笔记", "note")]:
        for item in sorted(folder.iterdir()):
            match = re.match(r"^(20\d{6}|\d{6})(?!\d)", item.stem)
            if not match or (kind == "note" and item.suffix != ".md") or (kind != "note" and not item.is_dir()):
                continue
            day = match.group(1)
            if len(day) == 6:
                day = "20" + day
            bucket = by_day.setdefault(day, {})
            if kind in bucket:
                raise ValueError(f"请核对同日重复场次 {day} {kind}")
            bucket[kind] = item
    for day, files in sorted(by_day.items()):
        note, scripts = files.get("note"), files.get("transcript")
        recording = recordings.get(day, {})
        folder = recording.get("recordingDirectory")
        transcripts = sorted(scripts.glob("*.txt")) if scripts else []
        videos = recording.get("videos", 0)
        partials = recording.get("incompleteDownloads", 0)
        if note and transcripts:
            coverage = "已收录笔记和逐字稿"
        elif transcripts or note:
            coverage = "已部分整理"
        elif videos:
            coverage = "待转录"
        elif partials:
            coverage = "仅有下载临时文件"
        else:
            coverage = "仅有场次目录"
        stem = (note or scripts or Path(folder)).stem
        title, summary = index_rows.get(stem, (re.sub(r"^(20\d{6}|\d{6})", "", stem).strip() or day, ""))
        sessions.append(dict(id=day, date=date(int(day[:4]),int(day[4:6]),int(day[6:])).isoformat(),
                             title=title, summary=summary, coverage=coverage,
                             note=relative(note) if note else None,
                             transcripts=[relative(p) for p in transcripts],
                             recordingDirectory=folder, videos=videos, incompleteDownloads=partials))
    refs = [
        ("研读索引", "course-assets/课程研读索引.md"), ("术语解码", "course-assets/术语解码表.md"),
        ("指标与公式", "course-assets/指标整理及选股公式.pdf"), ("课堂案例", "course-assets/从B1到卖点的课堂案例.md"),
        ("模块图", "20260415知行交易系统总结/知行交易模块.png"), ("B1 图例", "course-assets/10张图.png"),
        ("早期总结", "course-assets/体系元知识.md"), ("2026-10-28 历史快照", "course-assets/体系时令快照.md"),
        ("旧工作台需求", "course-assets/交易复盘与预案工作台产品需求文档.pdf"),
        ("使用者交易理念", "我交易的势道术法器.md"),
        ("趋势交易操作思维", "mimo-handoff/记忆/research_archive/mos_trading_philosophy_2_趋势交易操作思维.md"),
        ("使用者交易理念旧留档", "mimo-handoff/记忆/research_archive/mos_trading_philosophy_1_势道术法器.md"),
        ("Mimo 整理 · 课程体系", "mimo-handoff/师父课程/课程体系总纲v2全文版.md"),
        ("Mimo 整理 · 参数口径对照", "mimo-handoff/师父课程/参数口径对照表.md"),
        ("Mimo 整理 · 实现差异", "mimo-handoff/师父课程/差异审计.md"),
        ("旧版结构相关性定义", "mimo-handoff/记忆/tasks/v3-state-correlation-design.md"),
        ("旧版 N 型结构算法", "mimo-handoff/记忆/tasks/v4-core-algorithm.md"),
        ("v6 体系手册", "mimo-handoff/daily-signal-main/handbook.md"),
        ("v6-flow 资金榜口径", "mimo-handoff/记忆/tasks/v6-flow.md"),
    ]
    refs.extend(("B2 图例", relative(p)) for p in sorted(ASSETS.glob("B2*.jpg")))
    for _, path in refs:
        if not (ROOT / path).is_file():
            raise FileNotFoundError(path)
    # 保留旧教材的书签。网页和导读由本仓库 workbench 提供。
    for title, filename in [("旧工作台教材", "course.html"), ("旧工作台导读", "course-workflow.html")]:
        if not (HERE.parent / "workbench/assets" / filename).is_file():
            raise FileNotFoundError(filename)
        refs.append((title, "trending-trade/assets/" + filename))
    return dict(version=2, pathBase="knowledge/（trending-trade/assets/ 为 workbench/assets/ 旧书签）",
                sessions=sessions, references=[dict(title=title,path=path) for title,path in refs])


if __name__ == "__main__":
    data = build()
    target = HERE / "sources.json"
    target.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

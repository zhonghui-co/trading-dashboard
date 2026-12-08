"""从工作区真实目录和研读索引重建资料目录。课程正文保留在原处。"""
import json
import re
from datetime import date
from pathlib import Path


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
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
    # 兼容跨日、多段、仅存视频、仅存转录或尚在下载的场次。
    by_day = {}
    for folder, kind in [(ROOT, "recording"), (ASSETS / "逐字稿", "transcript"), (ASSETS / "去水笔记", "note")]:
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
        note, folder, scripts = files.get("note"), files.get("recording"), files.get("transcript")
        transcripts = sorted(scripts.glob("*.txt")) if scripts else []
        videos = sorted(folder.glob("*.mp4")) if folder else []
        partials = len(list(folder.glob("*.qkdownloading"))) if folder else 0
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
        stem = (note or folder or scripts).stem
        title, summary = index_rows.get(stem, (re.sub(r"^(20\d{6}|\d{6})", "", stem).strip() or day, ""))
        sessions.append(dict(id=day, date=date(int(day[:4]),int(day[4:6]),int(day[6:])).isoformat(),
                             title=title, summary=summary, coverage=coverage,
                             note=relative(note) if note else None,
                             transcripts=[relative(p) for p in transcripts],
                             recordingDirectory=relative(folder) if folder else None,
                             videos=len(videos), incompleteDownloads=partials))
    refs = [
        ("研读索引", "course-assets/课程研读索引.md"), ("术语解码", "course-assets/术语解码表.md"),
        ("指标与公式", "course-assets/指标整理及选股公式.pdf"), ("课堂案例", "course-assets/从B1到卖点的课堂案例.md"),
        ("模块图", "20260415知行交易系统总结/知行交易模块.png"), ("B1 图例", "course-assets/10张图.png"),
        ("早期总结", "course-assets/体系元知识.md"), ("2026-10-28 历史快照", "course-assets/体系时令快照.md"),
        ("旧工作台需求", "course-assets/交易复盘与预案工作台产品需求文档.pdf"),
        ("旧工作台教材", "trending-trade/assets/course.html"), ("旧工作台导读", "trending-trade/assets/course-workflow.html"),
        ("使用者交易理念留档", "mimo-handoff/记忆/research_archive/mos_trading_philosophy_1_势道术法器.md"),
    ]
    refs.extend(("B2 图例", relative(p)) for p in sorted(ASSETS.glob("B2*.jpg")))
    return dict(version=1, pathBase="资料工作区根目录", sessions=sessions,
                references=[dict(title=title,path=path) for title,path in refs if (ROOT/path).is_file()])


if __name__ == "__main__":
    data = build()
    target = HERE / "sources.json"
    target.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

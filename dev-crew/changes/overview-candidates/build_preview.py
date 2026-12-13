"""Rebuild the offline dual-list workspace from the pinned publication."""
import json
from pathlib import Path

from preview_data import build

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUTPUT = ROOT / ".local/review/archive/2026-12-11-第二稿.html"


def render(data):
    page = (HERE / "preview.html.in").read_text(encoding="utf-8")
    for marker, files in (
        ("__CSS__", [ROOT / "ui/theme.css", HERE / "preview.css", HERE / "linked-charts.css"]),
        ("__JS__", [ROOT / "ui/charts.js", HERE / "linked-charts.js", HERE / "preview.js"]),
    ):
        sources = "\n".join(path.read_text(encoding="utf-8") for path in files)
        page = page.replace(marker, sources)
    payload = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    return page.replace("__SAMPLE__", payload.replace("<", r"\u003c"))


def main():
    data = build()
    print(data["stats"])
    html = render(data)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    staging = OUTPUT.with_suffix(".html.tmp")
    staging.write_text(html, encoding="utf-8")
    staging.replace(OUTPUT)
    print(OUTPUT.relative_to(ROOT))


if __name__ == "__main__":
    main()

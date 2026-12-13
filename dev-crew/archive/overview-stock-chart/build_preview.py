"""Offline two-pane stock review. Reuse the independently checked candidate calculation."""
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE.parent / "overview-candidates"))
import preview_data

OUTPUT = ROOT / ".local/review/2026-12-11-全市场定式试算.html"


def render(sample):
    data = {k: sample[k] for k in ("day", "version", "days", "rows", "quality", "stats")}
    data["market"] = {k: sample["market"][k] for k in ("regime", "regimes", "marks", "since", "volume")}
    page = (HERE / "preview.html.in").read_text(encoding="utf-8")
    for token, files in (
        ("__CSS__", (ROOT / "ui/theme.css", HERE / "preview.css")),
        ("__JS__", (ROOT / "ui/charts.js", ROOT / "ui/stock-chart.js", HERE / "preview.js")),
    ):
        page = page.replace(token, "\n".join(p.read_text(encoding="utf-8") for p in files))
    payload = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    return page.replace("__SAMPLE__", payload.replace("<", r"\u003c"))


def main():
    sample = preview_data.build()
    html = render(sample)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    pending = OUTPUT.with_suffix(".html.tmp")
    pending.write_text(html, encoding="utf-8")
    pending.replace(OUTPUT)
    print(OUTPUT.relative_to(ROOT), sample["stats"])


if __name__ == "__main__":
    main()

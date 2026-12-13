"""Compatibility entry point for the independent market writer."""
import argparse
import json


def main(argv=None):
    from market_pipeline import status
    parser = argparse.ArgumentParser(description="检查独立行情库，默认只读。")
    parser.add_argument("--apply", action="store_true", help="实际执行启动时的更新和核验")
    parser.add_argument("--verify-only", action="store_true", help="强制复核已发布交易日的修订")
    options = parser.parse_args(argv)
    if options.apply:
        from market_pipeline.worker import run
        run(recheck=options.verify_only)
    data = status()
    print(json.dumps(data, ensure_ascii=False, indent=2))
    if not options.apply:
        print("只读预览。追加 --apply 运行独立行情管线。")
    return 0 if not options.apply or data["stage"] == "ready" else 65


if __name__ == "__main__":
    raise SystemExit(main())

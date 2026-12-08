"""Preview or run the existing publisher's daily market update and close verification."""
import argparse
import subprocess
import sys

from .engine import store


def main(argv=None):
    parser = argparse.ArgumentParser(description="更新原行情目录并核验收盘数据。默认预览调用。")
    parser.add_argument("--apply", action="store_true", help="执行预览中的行情作业")
    parser.add_argument("--verify-only", action="store_true", help="调用收盘核验及其缺数修复")
    options = parser.parse_args(argv)

    root = store.ROOT
    job = root / "jobs.py"
    action = "verify" if options.verify_only else "daily"
    if not job.is_file():
        parser.exit(2, f"行情发布程序缺失 {job}。TRADING_DATA_ROOT 须指向包含 jobs.py 的 trending-trade 安装目录。\n")
    command = [sys.executable, str(job), action]
    print(f"工作目录  {root}\n行情作业  jobs.py {action}", flush=True)
    if not options.apply:
        print("预览完成。追加 --apply 执行。")
        return 0
    return subprocess.run(command, cwd=root).returncode


if __name__ == "__main__":
    sys.exit(main())

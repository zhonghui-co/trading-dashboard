"""Offline migration and one-shot scheduled worker."""
import argparse
import json

from .service import status


def main():
    parser = argparse.ArgumentParser(description="管理独立本机行情")
    commands = parser.add_subparsers(required=True, dest="action")
    commands.add_parser("import", help="只读导入旧版行情").add_argument("source")
    update = commands.add_parser("update", help="检查并更新到最近收盘")
    update.add_argument("--recheck", action="store_true", help="重新检查已核验日的行情修订")
    commands.add_parser("status", help="查看发布状态和缺项")
    commands.add_parser("configure", help="在终端中输入本机行情密钥")
    args = parser.parse_args()
    if args.action == "configure":
        from .configure import configure
        try:
            return configure()
        except (OSError, ValueError) as error:
            parser.exit(1, f"配置未完成，{error}\n")
    if args.action == "import":
        from .importer import import_history
        import_history(args.source)
    elif args.action == "update":
        from .worker import run
        run(recheck=args.recheck)
    print(json.dumps(status(), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

"""Interactive setup. Credentials are never accepted over HTTP or argv."""
import getpass
import os
import tempfile
from pathlib import Path

from .storage import home


def configure():
    folder = home()
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    file = folder / "tushare.key"
    print("为本机独立行情管线配置 TuShare Token。密钥以明文保存在本机行情目录，仅当前账户可读写。")
    if os.environ.get("TUSHARE_TOKEN"):
        print("当前环境已设置 TUSHARE_TOKEN，启动时环境变量优先。")
    if file.exists():
        print("已有本机密钥。输入新密钥后替换，直接回车保留。")
    try:
        token = getpass.getpass("粘贴 Token 后回车，输入时不回显，留空取消　").strip()
    except (KeyboardInterrupt, EOFError):
        token = ""
    if not token:
        print("未改动配置。")
        return
    if not token.isascii() or not token.isprintable() or " " in token:
        raise ValueError("密钥含有空白或无效字符，请重新复制。")
    with tempfile.NamedTemporaryFile(dir=folder, mode="w", delete=False) as f:
        tmp = Path(f.name)
        try:
            os.fchmod(f.fileno(), 0o600)
            f.write(token)
            f.flush()
            os.fsync(f.fileno())
            os.replace(tmp, file)
        finally:
            tmp.unlink(missing_ok=True)
    print("已保存。请在行情终端点「数据未齐」→「重新检查」。权限和数据完整性以核验结果为准。")

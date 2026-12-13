"""Local SQLite snapshots. HTTP may create one, never supply a path or restore one."""
import argparse
import hashlib
import json
import os
import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1] / ".local"
NAMES = ("lifecycle.sqlite3", "journal.sqlite3", "workspace.sqlite3")
SIDECARS = ("-wal", "-shm", "-journal")


def _digest(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _readonly(path):
    return closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True))


def _check_db(path):
    if not path.is_file() or path.is_symlink() or path.stat().st_size == 0:
        raise ValueError("记录库文件缺失、为空或不是普通文件。")
    with _readonly(path) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        if db.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
            raise ValueError("本机记录库完整性检查失败。")


def create(ledger, journal, workspace):
    paths = [Path(p) for p in (ledger, journal, workspace)]
    root = paths[0].parent
    if any(p.parent != root or p.is_symlink() for p in paths) or (root / "backups").is_symlink():
        raise ValueError("请核对本机记录目录。")
    # SQLite's backup API can turn a zero-byte source into a valid but empty
    # database. Validate every present source before creating any copy.
    sources = []
    for path, name in zip(paths, NAMES):
        try:
            path.stat()
        except FileNotFoundError:
            if any(os.path.lexists(str(path)+suffix) for suffix in SIDECARS):
                raise ValueError("存在临时文件但缺少对应记录库，请核对本机记录。")
            continue
        _check_db(path)
        sources.append((path, name))
    if not sources:
        raise ValueError("尚无可备份的本机记录库。")
    now = datetime.now().astimezone()
    label = now.strftime("%Y%m%d-%H%M%S-") + uuid4().hex[:8]
    base = root / "backups"
    base.mkdir(mode=0o700, exist_ok=True)
    with TemporaryDirectory(dir=base, prefix=".writing-") as work:
        stage = Path(work)
        files = {}
        for source, name in sources:
            target = stage / name
            target.touch(mode=0o600)
            with _readonly(source) as src, closing(sqlite3.connect(target)) as dest:
                src.backup(dest)
                # Keep one portable file even when the source uses WAL.
                if dest.execute("PRAGMA journal_mode=DELETE").fetchone()[0] != "delete":
                    raise ValueError("备份未能转换成独立文件。")
            # Some SQLite builds leave an unused shared memory file on conversion.
            (stage / (name + "-shm")).unlink(missing_ok=True)
            _check_db(target)
            files[name] = _digest(target)
        manifest = stage / "manifest.json"
        manifest.touch(mode=0o600)
        manifest.write_text(json.dumps(dict(format=1, time=now.isoformat(), files=files), indent=2), encoding="utf-8")
        stage.rename(base / label)
    return {"id": label, "files": len(files)}


def check(folder):
    folder = Path(folder)
    manifest = folder / "manifest.json"
    if folder.is_symlink() or manifest.is_symlink() or not manifest.is_file():
        raise ValueError("缺少备份清单或目录无效。")
    info = json.loads(manifest.read_text(encoding="utf-8"))
    files = info.get("files") if isinstance(info, dict) else None
    if not isinstance(files, dict) or not files or info.get("format") != 1 or not set(files) <= set(NAMES):
        raise ValueError("备份清单格式无效。")
    present = {name for name in NAMES if os.path.lexists(folder / name)}
    if set(files) != present or any(os.path.lexists(folder / (name + suffix))
                                    for name in NAMES for suffix in SIDECARS):
        raise ValueError("清单与实际记录库不符或混入了临时文件。")
    for name, sha in files.items():
        path = folder / name
        if path.is_symlink() or not path.is_file() or _digest(path) != sha:
            raise ValueError(f"{name} 文件缺失或校验失败。")
        _check_db(path)
    return files


def restore(folder, into=ROOT):
    folder, into = Path(folder), Path(into)
    files = check(folder)
    if into.is_symlink() or any(os.path.lexists(into / (name + suffix))
                               for name in NAMES for suffix in ("", *SIDECARS)):
        raise ValueError("目标已有记录库、临时文件或为符号链接。请停止服务并选择空的记录目录。")
    into.mkdir(parents=True, mode=0o700, exist_ok=True)
    with TemporaryDirectory(dir=into) as work:
        for name, sha in files.items():
            staged = Path(work) / name
            staged.touch(mode=0o600)
            with (folder / name).open("rb") as source, staged.open("wb") as output:
                for block in iter(lambda: source.read(1024 * 1024), b""):
                    output.write(block)
            if _digest(staged) != sha:
                raise ValueError("备份校验失败，已取消恢复。")
        placed = []
        try:
            for name in files:
                os.link(Path(work) / name, into / name)
                placed.append(name)
        except OSError:
            for name in placed:
                if (into / name).samefile(Path(work) / name):
                    (into / name).unlink()
            raise
    return len(files)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="知行 · 本机记录备份")
    commands = parser.add_subparsers(dest="cmd", required=True)
    commands.add_parser("create")
    for action in ("check", "restore"):
        sub = commands.add_parser(action)
        sub.add_argument("folder", type=Path)
        if action == "restore":
            sub.add_argument("--into", type=Path, default=ROOT)
    args = parser.parse_args()
    try:
        if args.cmd == "create":
            print(ROOT / "backups" / create(*(ROOT / name for name in NAMES))["id"])
        elif args.cmd == "check":
            print("校验通过", *check(args.folder))
        else:
            print("已恢复", restore(args.folder, args.into), "个记录库")
    except (ValueError, OSError, sqlite3.Error) as err:
        parser.error(str(err))

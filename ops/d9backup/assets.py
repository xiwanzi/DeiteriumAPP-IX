"""Read-only file selection. Use uncompressed tar over the SSH pipe, never a game SSD archive."""

import hashlib
import json
import os
import tarfile
from pathlib import Path

from game import NODES, require, within, world

SKIP = {"logs", "cache", ".cache", "backups", "crash-reports", ".git", "session.lock"}
PACKS = (
    "mods",
    "plugins",
    "config",
    "defaultconfigs",
    "tacz",
    "kubejs",
    "scripts",
    "local",
    "paper-config",
    "youer-config",
    "arc_quest",
    "moonlight-global-datapacks",
    "libraries",
    "assets",
)


def is_audit_log(path, label):
    # Keep plugin JAR/config/language. Exclude active SQLite, sidecars and purge temp copies.
    if not label.startswith("amiya/") or "coreprotect" not in {
        s.lower() for s in path.parts
    }:
        return False
    name = path.name.lower()
    return any(
        s in name for s in (".db", ".sqlite", ".tmp", ".journal", ".wal", ".shm")
    ) or name.startswith(("database", "purge", "backup-"))


def files(folder, label):
    def check(p):
        require(
            not (p.is_symlink() or getattr(p, "is_junction", lambda: False)()),
            "link_refused",
        )

    check(folder)
    if folder.is_file():
        yield folder, label
        return
    require(folder.is_dir(), "missing_folder")

    def fail(e):
        raise e

    for parent, dirs, names in os.walk(folder, onerror=fail):
        dirs[:] = sorted(d for d in dirs if d.lower() not in SKIP)
        for d in dirs:
            check(Path(parent) / d)
        for n in sorted(names):
            p = Path(parent) / n
            if is_audit_log(p, label):
                continue
            if n.lower() in SKIP or n.endswith((".log", ".log.gz", ".log.0.lck")):
                continue
            if (label == "velocity/plugins" and p.parent.name == "deuterium-gateway"
                    and n in {"d9-maintenance", "d9-accepted", "d9-recovery", "d9-recovery-accepted"}):
                continue
            check(p)
            yield p, label + "/" + p.relative_to(folder).as_posix()


def selection(c, kind):
    nodes = {n: Path(p) for n, p in c["nodes"].items()}
    if kind in NODES:
        main = world(nodes[kind])
        worlds = [main]
        for suffix in ("_nether", "_the_end"):
            p = main.with_name(main.name + suffix)
            if p.exists():
                worlds.append(p)
        if kind == "login":
            for p in nodes[kind].iterdir():
                if (
                    p not in worlds
                    and (p / "level.dat").is_file()
                    and p.name not in c.get("skipMaps", [])
                ):
                    worlds.append(p)
        for p in worlds:
            yield from files(p, p.name)
    elif kind == "players":
        yield from files(Path(c["playerRoot"]), "inventory")
        for n in NODES:
            for key in c.get("pendingDirs", []):
                dest = within(nodes[n], key)
                yield from files(dest, n + "/" + dest.name)
    elif kind == "resources":
        for n in (*NODES, "velocity"):
            root = nodes[n]
            for key in ("plugins",) if n == "velocity" else PACKS:
                folder = root / key
                if key in ("plugins", "mods", "config"):
                    require(folder.is_dir(), "missing_resources")
                if folder.is_dir():
                    yield from files(folder, n + "/" + key)
            for p in sorted(root.iterdir()):
                if p.is_file() and p.suffix.lower() in (
                    ".jar",
                    ".properties",
                    ".toml",
                    ".json",
                    ".yml",
                    ".yaml",
                    ".bat",
                    ".ps1",
                    ".cfg",
                    ".conf",
                    ".txt",
                ):
                    yield from files(p, n + "/" + p.name)
    else:
        raise ValueError("unknown_scope")


def emit(c, kind, out):
    # A standard tar and optional prior SHA-256 list save unchanged release payloads.
    import sys

    static = kind == "resources"
    prior = (
        json.loads(sys.stdin.buffer.read(8 * 1024 * 1024) or b"{}") if static else {}
    )
    index = {}
    with tarfile.open(fileobj=out, mode="w|", bufsize=256 * 1024) as tar:
        count = 0
        for p, name in selection(c, kind):
            old = p.stat()
            if static and p.suffix.lower() in (".jar", ".zip", ".pak"):
                with p.open("rb") as f:
                    index[name] = hashlib.file_digest(f, "sha256").hexdigest()
                if prior.get(name) == index[name]:
                    continue
            tar.add(p, arcname=name, recursive=False)
            new = p.stat()
            require(
                old.st_size == new.st_size and old.st_mtime_ns == new.st_mtime_ns,
                "source_changed",
            )
            count += 1
        if static:
            import io

            raw = json.dumps(index).encode()
            item = tarfile.TarInfo("release-index.json")
            item.size = len(raw)
            tar.addfile(item, io.BytesIO(raw))
        require(count > 0, "empty_source")

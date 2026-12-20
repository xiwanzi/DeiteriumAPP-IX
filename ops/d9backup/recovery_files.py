"""Same-volume moves. Never delete a live directory, even during compensation."""

import json
import re
import os
import shutil
from pathlib import Path, PurePosixPath

from game import NODES, world
from vault import SQLITE, atomic, need, sha, validate


def clean(path):
    path = Path(path).absolute()
    need(
        path.resolve() == path
        and not path.is_symlink()
        and not getattr(path, "is_junction", lambda: False)(),
        "unsafe_path",
    )
    return path


def maps(c, node):
    base = clean(c["nodes"][node])
    primary = clean(world(base))
    need(primary.parent == base, "nested_world")
    targets = [primary]
    for suffix in ("_nether", "_the_end"):
        other = primary.with_name(primary.name + suffix)
        if other.exists():
            targets.append(clean(other))
    if node == "login":
        for p in base.iterdir():
            if (
                p not in targets
                and p.name not in c.get("skipMaps", [])
                and (p / "level.dat").is_file()
            ):
                targets.append(clean(p))
    return targets


def check_version(c, index):
    # An archive may contain credentials and executables. Never install either
    # from uploaded files. Whole-cluster data restores require matching binaries.
    from assets import selection

    # CMI rotates database copies independently of game releases. Keep verifying
    # their archive bytes during extraction, but exclude them from version identity.
    archive = re.compile(
        r"(?:login|amiya|odyssey|mek)/plugins/CMI/DatabaseBackups/"
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{2}-[0-9]{2}-[0-9]{2}_cmi[.]sqlite[.]db[.]zip",
        re.IGNORECASE,
    )
    expected = {k: v for k, v in (index or {}).items() if not archive.fullmatch(k)}
    current = {
        name: sha(path)
        for path, name in selection(c, "resources")
        if path.suffix.lower() in (".jar", ".zip", ".pak") and not archive.fullmatch(name)
    }
    need(expected and current == expected, "version_mismatch")


def validate_tree(p):
    clean(p)
    need(p.is_dir(), "missing_folder")
    for folder, dirs, files in os.walk(p, onerror=lambda _: need(False, "unreadable")):
        for name in dirs + files:
            child = Path(folder) / name
            need(
                not child.is_symlink()
                and not getattr(child, "is_junction", lambda: False)()
                and not (getattr(child.lstat(), "st_file_attributes", 0) & 1024),
                "link_refused",
            )


def prepare(c, target, work, index=None, configs=()):
    source = work / "input"
    plans = []

    def pair(active, incoming):
        active, incoming = clean(active), clean(incoming)
        need(
            active.exists() and incoming.exists() and active.is_dir() == incoming.is_dir(),
            "target_missing",
        )
        need(
            os.stat(active).st_dev == os.stat(work).st_dev
            and os.stat(incoming).st_dev == os.stat(work).st_dev,
            "different_volume",
        )
        need(
            incoming.is_relative_to(source)
            and not active.is_relative_to(work)
            and not work.is_relative_to(active),
            "bad_layout",
        )
        for item in plans:
            other = Path(item["live"])
            need(
                not (active.is_relative_to(other) or other.is_relative_to(active)),
                "overlapping_paths",
            )
        plans.append(dict(live=str(active), incoming=str(incoming), name=str(len(plans))))

    if target in ("cluster", "login"):
        validate(source / "sqlite", "sqlite")
    for node in NODES if target == "cluster" else (target,):
        paths = maps(c, node)
        stage = source / node
        need(
            set(p.name for p in paths) == set(p.name for p in stage.iterdir()), "world_set_changed"
        )
        for active in paths:
            incoming = stage / active.name
            need(
                (incoming / "level.dat").is_file() and (incoming / "level.dat").stat().st_size > 0,
                "missing_level",
            )
            need(not (incoming / "session.lock").exists(), "session_lock")
            pair(active, incoming)
        if node == "login":
            # Ignore the world copy of the live SQLite files and all WAL sidecars.
            database = stage / paths[0].name / "deuteriumpvp"
            database.mkdir(exist_ok=True)
            for name in SQLITE:
                for ext in ("", "-wal", "-shm", "-journal"):
                    old = database / (name + ext)
                    if old.exists():
                        old.rename(work / ("map-copy-" + old.name))
                shutil.copyfile(source / "sqlite" / name, database / name)
            need(all(not (database / (k + "-wal")).exists() for k in SQLITE), "sqlite_sidecar")
    if target == "cluster":
        check_version(c, index)
        for path in configs:
            rel = PurePosixPath(path)
            need(
                not rel.is_absolute()
                and ".." not in rel.parts
                and len(rel.parts) > 2
                and rel.parts[0] in NODES
                and rel.parts[1] in ("config", "defaultconfigs", "paper-config", "youer-config")
                and rel.suffix in (".json", ".toml", ".yaml", ".yml", ".cfg", ".conf")
                and "\\" not in path
                and ":" not in path,
                "unsafe_config",
            )
            pair(
                Path(c["nodes"][rel.parts[0]]).joinpath(*rel.parts[1:]), source / "resources" / path
            )
        roots = [(Path(c["playerRoot"]), "inventory")]
        for n in NODES:
            for item in c.get("pendingDirs", []):
                roots.append((Path(c["nodes"][n]) / item, n + "/" + Path(item).name))
        for live, key in roots:
            incoming = source / "players" / key
            # No file in a possibly omitted directory is not proof that it was empty.
            if not incoming.exists():
                need(live.is_dir() and not any(live.iterdir()), "missing_player_source")
                continue
            pair(live, incoming)
    atomic(work / "paths.json", plans)
    return plans


def switch(work, preserve_players):
    original = work / "original"
    original.mkdir()
    for pair in json.loads((work / "paths.json").read_text(encoding="utf8")):
        active = clean(pair["live"])
        incoming = clean(pair["incoming"])
        if active.is_dir():
            validate_tree(active)
            validate_tree(incoming)
        if preserve_players:
            for item in ("playerdata", "stats", "advancements", "players"):
                saved, current = incoming / item, active / item
                if saved.exists():
                    saved.rename(work / ("snapshot-" + pair["name"] + "-" + item))
                if current.exists():
                    shutil.copytree(current, saved)
        active.rename(original / pair["name"])
        incoming.rename(active)


def revert(work):
    # Existing original directories are the journal, including power loss
    # between the two renames. A second revert does not exchange them again.
    if not (work / "original").exists():
        return
    rejected = work / "rejected"
    rejected.mkdir(exist_ok=True)
    for pair in reversed(json.loads((work / "paths.json").read_text(encoding="utf8"))):
        backup = clean(work / "original" / pair["name"])
        if not backup.exists():
            continue
        active = clean(pair["live"])
        if active.exists():
            active.rename(rejected / pair["name"])
        backup.rename(active)

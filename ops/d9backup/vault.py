"""One Kopia repository. Successful storage, readable files and verified restore are distinct."""

import gzip
import hashlib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import tarfile
import uuid
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

MB = 1024**2
GAME = ("login", "amiya", "odyssey", "mek")
DB = ("mysql", "sqlite", "mariadb")
FILES = (*GAME, "resources", "players", "linux-files")
SCOPES = {
    "database": DB,
    "world": (*GAME, "players", "resources"),
    "full": DB + FILES,
    "release": DB + FILES,
    "fixed": DB + FILES,
}
SQL = {"mysql": "game.sql", "mariadb": "business.sql"}
ID = re.compile(r"[0-9a-f]{20,80}")
SCHEMAS = (
    "minecraft",
    "deuterium_core_v2_test",
    "deuterium_mail_v2_test",
    "deuterium_pve",
)
SQLITE = {"deuteriumpvp.sqlite", "confirmed-blueprint-draws.sqlite"}


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def need(condition, code):
    if not condition:
        raise ValueError(code)


def sha(file):
    digest = hashlib.sha256()
    with file.open("rb") as f:
        for data in iter(lambda: f.read(MB), b""):
            digest.update(data)
    return digest.hexdigest()


def atomic(path, data):
    tmp = path.with_suffix(".new-" + uuid.uuid4().hex)
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf8")
    os.replace(tmp, path)


def unpack(stream, dest, ceiling):
    """Stream standard tar into a new directory. No links, drive names or parent escapes."""
    total = 0
    with tarfile.open(fileobj=stream, mode="r|") as tar:
        for f in tar:
            parts = PurePosixPath(f.name).parts
            need(
                parts
                and not f.name.startswith("/")
                and not re.search(r"[\\:\x00-\x1f]", f.name)
                and all(
                    p not in ("..", ".")
                    and not p.endswith((" ", "."))
                    and not Path(p).is_reserved()
                    for p in parts
                ),
                "unsafe_member",
            )
            path = dest.joinpath(*parts)
            if f.isdir():
                path.mkdir(exist_ok=True, parents=True)
                continue
            need(
                f.isreg() and not f.issparse() and 0 <= f.size <= ceiling - total,
                "bad_member",
            )
            total += f.size
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("xb") as out:
                shutil.copyfileobj(tar.extractfile(f), out, MB)
            need(path.stat().st_size == f.size, "short_file")
    need(total > 0, "empty_tar")


def check_sql(file, kind):
    # Stream even unusually long INSERT statements in bounded fragments.
    schemas, tables = set(), set()
    complete = False
    with file.open("rb") as f:
        start = True
        while line := f.readline(256 * 1024):
            if start:
                if line.startswith(b"USE "):
                    schemas.add(line.split(b"\x60")[1].decode("ascii"))
                if line.startswith(b"CREATE TABLE "):
                    tables.add(line.split(b"\x60")[1].decode("ascii"))
                complete = complete or line.startswith(b"-- Dump completed on ")
            start = line.endswith(b"\n")
    expected = set(SCHEMAS) if kind == "mysql" else {"deuterium_backend"}
    anchors = (
        {
            "mmo_item_instances",
            "mmo_item_holds",
            "mmo_item_stock_moves",
            "mmo_item_deliveries",
            "mmo_weapons",
            "mmo_item_work",
            "player_data",
            "xconomy",
            "dc_items",
            "mail_deliveries",
        }
        if kind == "mysql"
        else {
            "commerce_resources_v2",
            "supply_orders",
            "supply_deliveries",
            "identities",
        }
    )
    need(complete and schemas == expected and tables >= anchors, "incomplete_sql")


def validate(folder, kind):
    if kind in SQL:
        check_sql(folder / SQL[kind], kind)
    elif kind == "sqlite":
        need({f.name for f in folder.iterdir()} == SQLITE, "sqlite_missing")
        for file in SQLITE:
            con = sqlite3.connect(
                (folder / file).resolve().as_uri() + "?mode=ro&immutable=1", uri=True
            )
            try:
                need(
                    con.execute("PRAGMA integrity_check").fetchall() == [("ok",)],
                    "sqlite_integrity",
                )
                need(
                    con.execute(
                        "SELECT count(*) FROM sqlite_master WHERE type='table'"
                    ).fetchone()[0]
                    > 0,
                    "sqlite_empty",
                )
            finally:
                con.close()
    elif kind in GAME:
        need(
            any(
                p.is_file() and p.stat().st_size > 0 for p in folder.glob("*/level.dat")
            ),
            "world_missing",
        )


def receive(raw, dest, kind, ceiling):
    dest.mkdir()
    with gzip.GzipFile(fileobj=raw, mode="rb") as src:
        if kind in SQL:
            with (dest / SQL[kind]).open("xb") as out:
                while chunk := src.read(MB):
                    need(out.tell() + len(chunk) <= ceiling, "limit")
                    out.write(chunk)
        else:
            unpack(src, dest, ceiling)
        while src.read(MB):
            pass  # require the gzip trailer and CRC even after tar EOF
    validate(dest, kind)


def inventory(root):
    return {
        p.relative_to(root).as_posix(): [p.stat().st_size, sha(p)]
        for p in sorted(root.rglob("*"))
        if p.is_file() and p != root / "manifest.json"
    }


def verify(path):
    m = json.loads((path / "manifest.json").read_text(encoding="utf8"))
    need(m["files"] == inventory(path), "content_mismatch")
    need(set(m["sources"]) <= set(SCOPES[m["scope"]]), "unexpected_source")
    for k in m["sources"]:
        validate(path / k, k)
    need(
        m["complete"]
        == (not m["failed"] and set(m["sources"]) == set(SCOPES[m["scope"]])),
        "bad_manifest",
    )
    return m


class Vault:
    def __init__(self, root, exe, password, reserve_gib=64):
        self.root = Path(root).resolve(strict=True)
        self.exe = str(Path(exe).resolve(strict=True))
        self.cfg = self.root / "repository.config"
        self.password = password
        self.reserve = reserve_gib * 1024**3
        need(password and reserve_gib >= 1, "credentials_or_reserve")

    def run(self, *args, timeout=3600):
        env = dict(
            os.environ,
            KOPIA_PASSWORD=self.password,
            KOPIA_CHECK_FOR_UPDATES="false",
            KOPIA_CACHE_DIRECTORY=str(self.root / "cache"),
        )
        proc = subprocess.run(
            [
                self.exe,
                "--config-file=" + str(self.cfg),
                "--disable-file-logging",
                "--disable-content-log",
                *map(str, args),
            ],
            cwd=self.root,
            env=env,
            capture_output=True,
            timeout=timeout,
        )
        if proc.returncode:
            raise RuntimeError("kopia_" + args[0] + "_" + str(proc.returncode))
        return proc.stdout

    def init(self):
        need(
            not self.cfg.exists() and not (self.root / "repo").exists(),
            "already_initialized",
        )
        self.run(
            "repository",
            "create",
            "filesystem",
            "--path=" + str(self.root / "repo"),
            "--no-persist-credentials",
            "--no-enable-actions",
        )
        self.policies()

    def policies(self):
        for key, (latest, hours, days, weeks) in {
            "database": (1, 48, 7, 0),
            "world": (1, 0, 7, 4),
            "full": (1, 0, 7, 4),
            "release": (3, 0, 0, 0),
            "fixed": (1, 0, 0, 0),
            "partial": (3, 0, 2, 0),
        }.items():
            path = self.root / "work" / key
            path.mkdir(exist_ok=True, parents=True)
            self.run(
                "policy",
                "set",
                path,
                "--compression=s2-default",
                "--keep-latest=" + str(latest),
                "--keep-hourly=" + str(hours),
                "--keep-daily=" + str(days),
                "--keep-weekly=" + str(weeks),
                "--keep-monthly=0",
                "--keep-annual=0",
            )

    def catalog(self):
        result = []
        for s in (
            json.loads(self.run("snapshot", "list", "--all", "--json") or b"[]") or []
        ):
            tags = s.get("tags") or {}
            batch = tags.get("tag:batch", tags.get("batch"))
            scope = tags.get("tag:scope", tags.get("scope"))
            if (
                not batch
                or scope not in SCOPES
                or s.get("incomplete")
                or s["rootEntry"]["summ"].get("numFailed")
            ):
                continue
            at = s["startTime"]
            if tags.get("tag:sourceutc", "").isdigit():
                at = datetime.fromtimestamp(
                    int(tags["tag:sourceutc"]), timezone.utc
                ).isoformat()
            result.append(
                dict(
                    batch=batch,
                    scope=scope,
                    id=s["id"],
                    object=s["rootEntry"]["obj"],
                    at=at,
                    complete=tags.get("tag:complete", tags.get("complete")) == "yes",
                    size=s["rootEntry"]["summ"]["size"],
                    pinned=bool(s.get("pins")),
                )
            )
        return sorted(result, key=lambda v: v["at"], reverse=True)

    def restore(self, snapshot, dest):
        dest = Path(dest).absolute()
        need(
            ID.fullmatch(snapshot) and not dest.exists() and not dest.is_symlink(),
            "new_target_required",
        )
        self.run(
            "snapshot",
            "restore",
            snapshot,
            dest,
            "--no-overwrite-files",
            "--no-overwrite-symlinks",
        )
        return verify(dest)

    def collect(self, scope, batch, pull, release=None):
        need(
            scope in SCOPES and re.fullmatch(r"[A-Za-z0-9_-]{1,80}", batch),
            "invalid_request",
        )
        existing = next((x for x in self.catalog() if x["batch"] == batch), None)
        if existing:
            need(existing["scope"] == scope, "batch_conflict")
            return existing
        # Only this run's transient directory can be removed. Previous Kopia snapshots are untouched.
        work = self.root / "work"
        work.mkdir(exist_ok=True)
        temp = work / ("incoming-" + uuid.uuid4().hex)
        temp.mkdir()
        manifest = dict(
            format=1, batch=batch, scope=scope, sources={}, failed={}, start=now()
        )
        try:
            try:
                for k in SCOPES[scope]:
                    start = now()
                    try:
                        limit = shutil.disk_usage(work).free - self.reserve
                        need(limit > MB, "low_space")
                        info = pull(k, temp / k, limit)
                        validate(temp / k, k)
                        if k in SQL:
                            from evidence import extract

                            proof = extract(temp / k / SQL[k], k)
                            need(proof["presenceChecked"], "missing_source_probe")
                            info = dict(info or {}, evidence=proof)
                        manifest["sources"][k] = dict(
                            start=start, end=now(), **(info or {})
                        )
                    except Exception as e:
                        if (temp / k).exists():
                            shutil.rmtree(temp / k)
                        manifest["failed"][k] = reason(e)
            finally:
                if release:
                    try:
                        release()
                    except Exception as error:
                        manifest["failed"]["window"] = reason(error)
            need(
                manifest["sources"],
                next(iter(manifest["failed"].values()), "all_sources_failed"),
            )
            full = not manifest["failed"]
            manifest.update(complete=full, end=now(), files=inventory(temp))
            # Budget for a worst-case, non-deduplicated second copy before publishing.
            need(
                shutil.disk_usage(work).free
                > self.reserve + sum(x[0] for x in manifest["files"].values()),
                "low_space",
            )
            atomic(temp / "manifest.json", manifest)
            path = work / (scope if full else "partial")
            if path.exists():
                need(path.resolve() == path and not path.is_symlink(), "unsafe_workdir")
                if (path / "manifest.json").is_file():
                    # A prior power loss may have left signed-off staging. Preserve, don't merge it.
                    path.rename(work / ("interrupted-" + uuid.uuid4().hex))
                else:
                    path.rmdir()
            temp.rename(path)
            temp = path
            args = [
                "snapshot",
                "create",
                path,
                "--json",
                "--parallel=2",
                "--force-disable-actions",
                "--tags=sourceutc:"
                + str(int(datetime.fromisoformat(manifest["start"]).timestamp())),
                "--tags=batch:" + batch,
                "--tags=scope:" + scope,
                "--tags=complete:" + ("yes" if full else "no"),
            ]
            if scope == "fixed" and full:
                args.append("--pin=manual")
            snap = json.loads(self.run(*args))
            need(
                not snap.get("incomplete")
                and not snap["rootEntry"]["summ"].get("numFailed"),
                "kopia_partial",
            )
            return dict(
                id=snap["id"],
                batch=batch,
                scope=scope,
                complete=full,
                failed=manifest["failed"],
                at=snap["startTime"],
                size=snap["rootEntry"]["summ"]["size"],
            )
        finally:
            shutil.rmtree(temp)


def reason(e):
    if isinstance(e, (ValueError, RuntimeError)) and re.fullmatch(
        r"[a-z_0-9]{2,64}", str(e)
    ):
        return str(e)
    return type(e).__name__

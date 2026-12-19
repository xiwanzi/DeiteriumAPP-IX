"""Windows scheduled job and offline restore entry point. One writer per vault."""

import argparse
import contextlib
import datetime as dt
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path

from vault import (
    DB,
    GAME,
    SCOPES,
    Vault,
    atomic,
    inventory,
    need,
    now,
    reason,
    receive,
    sha,
    validate,
)

UTC8 = dt.timezone(dt.timedelta(hours=8))


def load(path, default=None):
    return (
        json.loads(path.read_text(encoding="utf-8-sig")) if path.exists() else default
    )


@contextlib.contextmanager
def lock(path):
    import msvcrt

    with path.open("a+b") as f:
        f.seek(0)
        msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        yield


class Remote:
    def __init__(self, config, vault):
        self.c = config
        self.v = vault
        self.batch = None
        self.deadline = 0

    def ssh(self, side, command):
        user = self.c[side]
        need(
            re.fullmatch(r"[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+", user)
            and user.split("@")[0].lower() not in ("ovo", "root", "administrator"),
            "restricted_account_required",
        )
        return [
            "ssh.exe",
            "-T",
            "-F",
            "none",
            "-o",
            "StrictHostKeyChecking=yes",
            "-o",
            "BatchMode=yes",
            "-o",
            "IdentitiesOnly=yes",
            "-o",
            "ConnectTimeout=10",
            "-o",
            "ServerAliveInterval=15",
            "-o",
            "ServerAliveCountMax=3",
            "-o",
            "UserKnownHostsFile=" + self.c["knownHosts"],
            "-i",
            self.c["identity"],
            user,
            command,
        ]

    def call(self, side, command, data=b"", timeout=40):
        result = subprocess.run(
            self.ssh(side, command), input=data, capture_output=True, timeout=timeout
        )
        if result.returncode:
            msg = result.stderr.decode(errors="ignore")
            code = re.search(r"incomplete ([a-z_]{2,48})\s*$", msg)
            raise RuntimeError(
                code[1] if code else "failed_" + command.replace("-", "_")
            )
        return result.stdout

    def pause(self, batch):
        need(self.c.get("allowStop") is True, "stop_disabled")
        need(shutil.disk_usage(self.v.root).free > self.v.reserve, "low_space")
        try:
            self.call("linux", "gate", batch.encode())
        except Exception:
            with contextlib.suppress(Exception):
                self.call("linux", "ungate", batch.encode())
            raise
        self.batch = batch
        self.deadline = time.monotonic() + 800
        try:
            time.sleep(5)
            self.call("game", "pause", timeout=140)
        except Exception:
            self.release()
            raise

    def release(self):
        batch = self.batch
        if not batch:
            return
        self.batch = None
        try:
            self.call("game", "resume", timeout=120)
        finally:
            self.call("linux", "ungate", batch.encode())

    def pull(self, k, dest, limit):
        if k == "resources":
            with tempfile.TemporaryDirectory(
                dir=self.v.root / "work", prefix="reuse-"
            ) as temp:
                return self._transfer(k, dest, limit, Path(temp) / "prior")
        return self._transfer(k, dest, limit, None)

    def _transfer(self, k, dest, limit, cache):
        side = "linux" if k in ("mariadb", "linux-files") else "game"
        timeout = min(1200, self.deadline - time.monotonic()) if self.batch else 600
        need(timeout > 5, "window_closed")
        old = {}
        if k == "resources":
            # Read reusable artifacts only from the last complete, still-existing snapshot.
            prior = next(
                (
                    x
                    for x in self.v.catalog()
                    if x["complete"]
                    and x["scope"] in ("world", "full", "fixed", "release")
                ),
                None,
            )
            if prior:
                need(limit > prior["size"], "low_space")
                try:
                    self.v.run(
                        "snapshot",
                        "restore",
                        prior["id"] + "/resources",
                        cache,
                        timeout=120,
                    )
                    old = load(cache / "release-index.json", {})
                except RuntimeError:
                    shutil.rmtree(cache, ignore_errors=True)
                limit = min(limit, shutil.disk_usage(self.v.root).free - self.v.reserve)
                need(limit > 0, "low_space")
        payload = json.dumps(old).encode() if k == "resources" else b""
        need(len(payload) <= 8 * 1024**2, "inventory_limit")
        with subprocess.Popen(
            self.ssh(side, k),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
        ) as p:
            timer = threading.Timer(timeout, p.kill)
            timer.start()
            try:
                p.stdin.write(payload)
                p.stdin.close()
                receive(p.stdout, dest, k, limit)
                need(p.wait() == 0, "transfer_failed")
            finally:
                timer.cancel()
                if p.poll() is None:
                    p.kill()
        if k == "resources":
            index = load(dest / "release-index.json", {})
            need(index, "missing_artifacts")
            for name, digest in index.items():
                target = dest / name
                need(
                    target.resolve().is_relative_to(dest.resolve())
                    if hasattr(Path, "is_relative_to")
                    else dest.resolve() in target.resolve().parents,
                    "unsafe_member",
                )
                if not target.exists():
                    need(old.get(name) == digest, "cache_miss")
                    target.parent.mkdir(exist_ok=True, parents=True)
                    (cache / name).rename(target)
                need(sha(target) == digest, "artifact_hash")
        return {}


def due(state, local):
    if not state.get("enabled", True):
        return []
    work = []
    if state.get("hour") != local.strftime("%Y%m%d%H"):
        work.append("database")
    if 2 <= local.hour < 5 and state.get("date") != local.strftime("%Y%m%d"):
        work.append("full")
    return work


def status(v, state, local):
    snapshots = v.catalog()
    good = {s["id"]: s for s in snapshots if s["complete"]}
    # Pins change Kopia manifest IDs, but not the content-addressed root object.
    verified = [
        dict(scope=s["scope"], at=s["at"], proof=state["proofs"][s["object"]])
        for s in good.values()
        if s.get("object") in state.get("proofs", {})
    ]

    def last(kind):
        return next((s["at"] for s in good.values() if s["scope"] in kind), None)

    disk = shutil.disk_usage(v.root)
    enabled = state.get("enabled", True)
    result = {
        k: state[k]
        for k in (
            "ack",
            "lastError",
            "failures",
            "lastAction",
            "lastAttempt",
            "missing",
            "used",
        )
        if k in state
    }
    result.update(
        enabled=enabled,
        updated=now(),
        free=disk.free,
        low=disk.free < v.reserve,
        database=last(("database", "full", "release", "fixed")),
        world=last(("world", "full", "release", "fixed")),
        full=last(("full", "release", "fixed")),
        proofs=verified[:20],
        next=(
            local.replace(minute=0, second=0, microsecond=0) + dt.timedelta(hours=1)
        ).isoformat()
        if enabled
        else None,
        points=[
            {k: s[k] for k in ("batch", "at", "scope", "pinned")} for s in good.values()
        ],
    )
    return result


def execute(v, r, scope, batch):
    previous = next((s for s in v.catalog() if s["batch"] == batch), None)
    if previous:
        need(previous["scope"] == scope, "batch_conflict")
        return previous
    if scope != "database":
        r.pause(batch)

    def release():
        if not r.batch:
            return
        try:
            r.call("game", "stopped")
            r.call("linux", "gate-check", batch.encode())
        finally:
            r.release()

    try:
        return v.collect(scope, batch, r.pull, release)
    finally:
        if r.batch:
            r.release()


def isolated(v, batch, part=""):
    snap = next(
        (s for s in v.catalog() if s["batch"] == batch and (s["complete"] or part)),
        None,
    )
    need(snap, "no_complete_source")
    need(shutil.disk_usage(v.root).free > v.reserve + snap["size"], "low_space")
    need(
        not part or part in (*GAME, *DB, "players", "resources", "linux-files"),
        "unknown_scope",
    )
    target = v.root / "restore" / (batch + ("-" + part if part else ""))
    need(
        re.fullmatch(r"[A-Za-z0-9_-]{1,80}", batch)
        and target.parent.resolve() == v.root / "restore",
        "bad_target",
    )
    target.parent.mkdir(exist_ok=True)
    if part:
        need(not target.exists() and not target.is_symlink(), "new_target_required")
        m = json.loads(v.run("show", snap["object"] + "/manifest.json"))
        need(m["batch"] == batch and part in m["sources"], "missing_source")
        subset = {
            p[len(part) + 1 :]: value
            for p, value in m["files"].items()
            if p.startswith(part + "/")
        }
        v.run(
            "snapshot",
            "restore",
            snap["id"] + "/" + part,
            target,
            "--no-overwrite-files",
            "--no-overwrite-symlinks",
        )
        need(subset and subset == inventory(target), "content_mismatch")
        validate(target, part)
        return target
    m = v.restore(snap["id"], target)
    need(m["batch"] == batch and m["complete"], "wrong_source")
    return target


def accept(v, state, receipt):
    # Explicit operator action on the vault only. The web API cannot create proof.
    report = load(Path(receipt))
    need(
        report.get("passed") is True and report["kind"] == "database",
        "need_import_proof",
    )
    row = next(
        (s for s in v.catalog() if s["batch"] == report["batch"] and s["complete"]),
        None,
    )
    need(row, "expired_snapshot")
    manifest = v.run("show", row["object"] + "/manifest.json")
    need(
        hashlib.sha256(manifest).hexdigest() == report["manifest"], "different_snapshot"
    )
    need(
        set(json.loads(manifest)["sources"]) >= set(DB)
        and report["mysql"]["schema"] == 2
        and report["mariadb"]["tables"] > 0,
        "incomplete_import",
    )
    state.setdefault("proofs", {})[row["object"]] = {
        k: report[k] for k in ("passed", "kind", "verified")
    }


def tick(v, r, state, save):
    local = dt.datetime.now(UTC8)
    day = local.strftime("%Y%m%d")
    req = {}
    try:
        req = json.loads(r.call("linux", "request"))
    except Exception:
        state["lastError"] = "control_unreachable"
    actions = []
    if req and req.get("id") != state.get("ack"):
        need(re.fullmatch(r"job_[0-9a-f]{32}", req["id"]), "request_id")
        if req.get("expires", 0) < time.time():
            state.update(ack=req["id"], lastError="request_expired")
        elif req["action"] in ("enable", "disable"):
            state["enabled"] = req["action"] == "enable"
            state["ack"] = req["id"]
        else:
            actions.append((req["action"], req["id"]))
    for scope in due(state, local):
        if not any(s == scope for s, _ in actions) and time.time() >= state.get(
            "retry", {}
        ).get(scope, 0):
            actions.append((scope, None))
    # A busy game cannot suppress a due database export.
    actions.sort(key=lambda x: x[0] != "database")
    for scope, job in actions:
        state.update(lastAttempt=now(), lastAction=scope)
        try:
            if scope == "extract":
                isolated(v, req["batch"], req.get("part", ""))
            elif scope == "unpin":
                snap = next(
                    (
                        s
                        for s in v.catalog()
                        if s["batch"] == req["batch"] and s["scope"] == "fixed"
                    ),
                    None,
                )
                need(snap, "snapshot_missing")
                v.run("snapshot", "pin", "--remove=manual", snap["id"])
            else:
                need(scope in SCOPES, "unknown_scope")
                batch = job or (local.strftime("%Y%m%d%H%M") + "-" + scope)
                row = execute(v, r, scope, batch)
                state.setdefault("missingByScope", {})[scope] = list(
                    row.get("failed", {})
                )
                state["missing"] = sorted(
                    {k for items in state["missingByScope"].values() for k in items}
                )
                if "window" in row.get("failed", {}):
                    raise RuntimeError(row["failed"]["window"])
                need(row["complete"], "incomplete_sources")
                if scope == "database":
                    state["hour"] = local.strftime("%Y%m%d%H")
                if scope in ("full", "release", "fixed"):
                    state["date"] = day
            state.get("incidents", {}).pop(scope, None)
            state.setdefault("retry", {}).pop(scope, None)
        except Exception as e:
            log = state.setdefault("incidents", {})
            log[scope] = {
                "reason": reason(e),
                "count": 1 + log.get(scope, {}).get("count", 0),
            }
            state.setdefault("retry", {})[scope] = time.time() + (
                900 if log[scope]["count"] < 3 else 1800
            )
        if job:
            state["ack"] = job
        failures = list(state.get("incidents", {}).values())
        state["lastError"] = failures[-1]["reason"] if failures else ""
        state["failures"] = max([x["count"] for x in failures] + [0])
        save()
    if actions or "used" not in state:
        state["used"] = sum(
            f.stat().st_size for f in (v.root / "repo").rglob("*") if f.is_file()
        )
    save()
    r.call(
        "linux", "status", json.dumps(status(v, state, dt.datetime.now(UTC8))).encode()
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument(
        "op",
        choices=(
            "init",
            "connect",
            "policy",
            "status",
            "tick",
            "run",
            "restore",
            "verify",
            "maintenance",
            "accept",
        ),
    )
    parser.add_argument("value", nargs="?")
    args = parser.parse_args()
    cfg = load(args.config)
    v = Vault(
        cfg["root"],
        cfg["kopia"],
        sys.stdin.readline().rstrip("\r\n"),
        cfg.get("reserveGiB", 64),
    )
    remote = Remote(cfg, v)
    statefile = v.root / "state.json"
    state = load(statefile, {})

    def save():
        atomic(statefile, state)

    with lock(v.root / "job.lock"):
        if args.op == "init":
            v.init()
        elif args.op == "connect":
            need(
                not v.cfg.exists() and (v.root / "repo").is_dir(), "need_existing_repo"
            )
            v.run(
                "repository",
                "connect",
                "filesystem",
                "--path=" + str(v.root / "repo"),
                "--readonly",
                "--no-persist-credentials",
                "--no-enable-actions",
            )
        elif args.op == "policy":
            v.policies()
        elif args.op == "run":
            need(args.value in SCOPES, "unknown_scope")
            row = execute(v, remote, args.value, "cli_" + uuid.uuid4().hex)
            print(json.dumps(row))
            need(row["complete"], "incomplete_sources")
        elif args.op == "restore":
            print(isolated(v, *args.value.split("/", 1)))
        elif args.op == "status":
            print(json.dumps(status(v, state, dt.datetime.now(UTC8))))
        elif args.op == "tick":
            tick(v, remote, state, save)
        elif args.op == "accept":
            accept(v, state, args.value)
            save()
        elif args.op == "verify":
            v.run("snapshot", "verify", "--verify-files-percent=100")
        else:
            v.run("maintenance", "run", "--full")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print("FAILED " + reason(e), file=sys.stderr)
        sys.exit(1)

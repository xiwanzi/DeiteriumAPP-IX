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
import threading
import time
import uuid
from pathlib import Path

import recovery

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
            self.c.get("recoveryIdentity",self.c["identity"]) if side.endswith("Recovery") else self.c["identity"],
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

    def preflight(self, game_check):
        need(self.c.get("allowStop") is True, "stop_disabled")
        need(shutil.disk_usage(self.v.root).free > self.v.reserve, "low_space")
        self.v.run("repository", "status", timeout=20)
        self.call("linux", "preflight")
        self.call("game", game_check)

    def pause(self, batch, daily=False):
        self.preflight("final-check" if daily else "manual-check")
        # Keep the collector deadline relative to the same minute as the watchdog.
        elapsed = time.time() % 60 if daily else 0
        self.deadline = time.monotonic() + 1080 - elapsed
        try:
            self.call("linux", "gate", batch.encode())
        except Exception:
            with contextlib.suppress(Exception):
                self.call("linux", "ungate", batch.encode())
            raise
        self.batch = batch
        try:
            self.call("game", "pause-daily" if daily else "pause", timeout=300)
        except Exception:
            self.release()
            raise

    def release(self):
        if not self.batch:
            return
        # Do not open the gateway if even one intended instance is not game-ready.
        self.call("game", "resume", timeout=215)
        self.call("linux", "ungate", self.batch.encode())
        self.batch = None

    def pull(self, k, dest, limit):
        side = "linux" if k in ("mariadb", "linux-files") else "game"
        timeout = min(1200, self.deadline - time.monotonic()) if self.batch else 600
        need(timeout > 5, "window_closed")
        # The existing exporter interprets an empty index as a complete resource stream.
        # Deduplicate on Kopia ingestion, outside the stopped-server window.
        payload = b"{}" if k == "resources" else b""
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
                need(target.is_file() and sha(target) == digest, "artifact_hash")
        return {}


def due(state, local):
    if not state.get("enabled", True):
        return []
    work = []
    if local.minute >= 15 and state.get("hour") != local.strftime("%Y%m%d%H"):
        work.append("database")
    if (
        state.get("fullEnabled")
        and local.hour == 6
        and local.minute == 0
        and state.get("attemptDay") != local.strftime("%Y%m%d")
    ):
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
        and state["proofs"][s["object"]].get("stage") == "verified"
    ]

    def last(kind):
        return next((s["at"] for s in good.values() if s["scope"] in kind), None)

    disk = shutil.disk_usage(v.root)
    enabled = state.get("enabled", True)
    result = {
        k: state[k]
        for k in (
            "ack",
            "recovery",
            "restoreTargets",
            "lastError",
            "failures",
            "lastAction",
            "lastExtracted",
            "lastImported",
            "lastAttempt",
            "lastSeconds",
            "reopen",
            "missing",
            "used",
        )
        if k in state
    }
    result.update(
        enabled=enabled,
        fullEnabled=bool(state.get("fullEnabled")),
        updated=now(),
        free=disk.free,
        low=disk.free < v.reserve,
        database=last(("database", "full", "release", "fixed")),
        world=last(("world", "full", "release", "fixed")),
        full=last(("full", "release", "fixed")),
        proofs=verified[:20],
        next=(
            local.replace(minute=15, second=0, microsecond=0)
            + dt.timedelta(hours=int(local.minute >= 15))
        ).isoformat()
        if enabled
        else None,
        points=[
            dict({k: s[k] for k in ("batch", "at", "scope", "pinned")}, revision=recovery.revision(s))
            for s in good.values()
        ],
    )
    return result


def execute(v, r, scope, batch, daily=False):
    previous = next((s for s in v.catalog() if s["batch"] == batch), None)
    if previous:
        need(previous["scope"] == scope, "batch_conflict")
        return previous
    if scope != "database":
        r.pause(batch, daily)

    released = False

    def release():
        nonlocal released
        released = True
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
        if r.batch and not released:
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
    need(report.get("kind") == "database", "need_import_proof")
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
        and report["mysql"]["tables"] > 0
        and report["mariadb"]["tables"] > 0,
        "incomplete_import",
    )
    if report.get("stage") == "imported" and report.get("passed") is False:
        # Older archives can document a successful import but never gain a business proof.
        return
    need(
        report.get("passed") is True
        and report.get("stage") == "verified"
        and bool(report.get("verified"))
        and all(
            report[k].get("evidence", {}).get("presenceChecked")
            for k in ("mysql", "mariadb")
        ),
        "incomplete_import",
    )
    from evidence import CRITICAL

    for k, dbs in CRITICAL.items():
        reference = json.loads(manifest)["sources"][k].get("evidence")
        need(
            reference and reference == report[k]["evidence"],
            "different_business_evidence",
        )
        fields = report[k]["evidence"]["fields"]
        need(
            set(fields)
            == {db + "." + name for db, names in dbs.items() for name in names.split()}
            and all(
                isinstance(f["count"], int)
                and f["count"] >= 0
                and re.fullmatch("[a-f0-9]{64}", f["sha256"])
                for f in fields.values()
            ),
            "missing_checked_tables",
        )
    for t, k in (("mmo_item_instances", "items"), ("mmo_weapons", "weapons")):
        need(
            report["mysql"]["evidence"]["fields"]["deuterium_pve." + t]["count"]
            == report["mysql"][k],
            "receipt_inconsistent",
        )
    state.setdefault("proofs", {})[row["object"]] = {
        k: report[k] for k in ("passed", "kind", "verified", "stage")
    }


def tick(v, r, state, save):
    state["restoreTargets"]=recovery.targets(r.c)
    # A previous process may have died between a write and its receipt.
    # Never replay a restore or allow the 06:00 watchdog to take over.
    previous=state.get("recovery",{})
    if previous.get("state") in ("running","review"):
        if previous["state"]=="running":
            previous.update(state="review",step="review",error="recovery_interrupted",updated=now())
            state["ack"]=previous["id"]
            save()
        r.call("linux","status",json.dumps(status(v,state,dt.datetime.now(UTC8))).encode())
        return
    done=threading.Event()
    def heartbeat():
        while not done.wait(45):
            with contextlib.suppress(Exception):
                r.call("linux","progress",json.dumps({"action":state.get("lastAction",""),
                    "recovery":state.get("recovery")}).encode(),timeout=12)
    thread=threading.Thread(target=heartbeat,daemon=True)
    thread.start()
    try:
        tick_locked(v,r,state,save)
    finally:
        done.set()
        thread.join()
    r.call("linux","status",json.dumps(status(v,state,dt.datetime.now(UTC8))).encode())


def tick_locked(v, r, state, save):
    local = dt.datetime.now(UTC8)
    day = local.strftime("%Y%m%d")
    state["fullEnabled"] = r.c.get("allowStop") is True
    if not state["fullEnabled"]:
        for scope in ("full", "release", "fixed", "world"):
            for key in ("incidents", "retry", "missingByScope"):
                state.get(key, {}).pop(scope, None)
        state["missing"] = state.get("missingByScope", {}).get("database", [])
        remaining = list(state.get("incidents", {}).values())
        state["failures"] = max([i["count"] for i in remaining] + [0])
        state["lastError"] = remaining[-1]["reason"] if remaining else ""
    if state.get("reopen"):
        r.batch = state["reopen"]
        try:
            r.release()
            state.pop("reopen")
            save()
        except Exception:
            r.batch = None
            state["lastError"] = "restart_pending"

    req = {}
    try:
        req = json.loads(r.call("linux", "request"))
    except Exception:
        state["lastError"] = "control_unreachable"
    actions = []
    if req and req.get("id") != state.get("ack"):
        need(re.fullmatch(r"job_[0-9a-f]{32}", req["id"]), "request_id")
        if req.get("action")=="restore":
            if state.get("reopen"):
                state.update(ack=req["id"],lastError="restart_pending")
                save()
            else:
                recovery.handle(v,r,req,state,save)
            return
        if req.get("expires", 0) < time.time():
            state.update(ack=req["id"], lastError="request_expired")
        elif req["action"] in ("enable", "disable"):
            state["enabled"] = req["action"] == "enable"
            state["ack"] = req["id"]
        else:
            actions.append((req["action"], req["id"]))
    if not state["fullEnabled"]:
        for cmd, job in list(actions):
            if cmd in ("full", "release", "world", "fixed"):
                actions.remove((cmd, job))
                state["ack"] = job
    notice = (local.hour == 4 and local.minute >= 55) or local.hour == 5
    if (
        state["fullEnabled"]
        and notice
        and state.get("enabled", True)
        and state.get("cancelled") != day
    ):
        try:
            r.preflight("arm")
            state["armed"] = day
        except Exception as exc:
            state["lastError"] = reason(exc)
            if state.get("armed") == day:
                state["cancelled"] = day
                with contextlib.suppress(Exception):
                    r.call("game", "cancel")
    if (
        notice
        and state.get("armed") == day
        and (not state.get("enabled", True) or not state["fullEnabled"])
    ):
        with contextlib.suppress(Exception):
            r.call("game", "cancel")
        state["cancelled"] = day
    for scope in due(state, local):
        if scope == "full":
            state["attemptDay"] = day
            save()
            if state.get("armed") == day and state.get("cancelled") != day:
                actions.insert(0, ("full", None))
            else:
                state["lastError"] = "maintenance_not_armed"
            continue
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
                state["lastExtracted"] = now()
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
                fixed_time = scope == "full" and job is None
                if scope in ("world", "release", "fixed", "full") and not fixed_time:
                    need(
                        not notice and not (local.hour == 6 and local.minute < 30),
                        "maintenance_reserved",
                    )
                t0 = time.monotonic()
                row = execute(v, r, scope, batch, daily=fixed_time)
                state["lastSeconds"] = round(time.monotonic() - t0, 1)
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
                    state["hour"] = local.strftime("%Y%m%d%H")
            state.get("incidents", {}).pop(scope, None)
            state.setdefault("retry", {}).pop(scope, None)
        except Exception as e:
            if getattr(r, "batch", None):
                state["reopen"] = r.batch
                r.batch = None
            if scope == "full" and job is None and not state.get("reopen"):
                with contextlib.suppress(Exception):
                    r.call("game", "cancel")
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
        state["lastError"] = (
            "restart_pending"
            if state.get("reopen")
            else failures[-1]["reason"]
            if failures
            else ""
        )
        state["failures"] = max([x["count"] for x in failures] + [0])
        save()
    if actions or "used" not in state:
        state["used"] = sum(
            f.stat().st_size for f in (v.root / "repo").rglob("*") if f.is_file()
        )
    save()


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
    state["fullEnabled"] = cfg.get("allowStop") is True

    def save():
        atomic(statefile, state)

    with lock(v.root / "job.lock"):
        if args.op=="run":
            need(state.get("recovery",{}).get("state") not in ("review","running"),"recovery_locked")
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
            state["lastExtracted"] = now()
            save()
        elif args.op == "status":
            print(json.dumps(status(v, state, dt.datetime.now(UTC8))))
        elif args.op == "tick":
            tick(v, remote, state, save)
        elif args.op == "accept":
            accept(v, state, args.value)
            state["lastImported"] = now()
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

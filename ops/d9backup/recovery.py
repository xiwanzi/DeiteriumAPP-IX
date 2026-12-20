"""One restore per vault. The panel can only select an existing batch and a fixed target."""

import contextlib
import datetime as dt
import gzip
import hashlib
import io
import json
import re
import shutil
import subprocess
import tarfile
import tempfile
import threading
import time
from pathlib import Path

from vault import GAME, SQL, SCOPES, atomic, inventory, need, now, reason, validate


def targets(config):
    if not config.get("allowStop") or not config.get("gameRecovery"):
        return []
    return [
        k
        for k in (*GAME, "cluster")
        if k in config.get("restoreTargets", []) and (k != "cluster" or config.get("linuxRecovery"))
    ]


def revision(row):
    return hashlib.sha256(row["object"].encode()).hexdigest() if row.get("object") else ""


def select(v, request):
    rows = [row for row in v.catalog() if row["batch"] == request["batch"] and row["complete"]]
    need(
        len(rows) == 1 and revision(rows[0]) and revision(rows[0]) == request["revision"],
        "snapshot_changed",
    )
    row = rows[0]
    target = request["part"]
    need(
        row["scope"] in ("full", "release", "fixed")
        or (row["scope"] == "world" and target in ("amiya", "odyssey", "mek")),
        "wrong_scope",
    )
    need(shutil.disk_usage(v.root).free > v.reserve + row["size"], "low_space")
    return row


def materialize(v, row, target, stage):
    if target == "cluster":
        m = v.restore(row["id"], stage)
    else:
        m = json.loads(v.run("show", row["object"] + "/manifest.json"))
        for key in [target, "sqlite"] if target == "login" else [target]:
            dest = stage / key
            dest.parent.mkdir(exist_ok=True)
            v.run(
                "snapshot",
                "restore",
                row["id"] + "/" + key,
                dest,
                "--no-overwrite-files",
                "--no-overwrite-symlinks",
            )
            expected = {
                k[len(key) + 1 :]: val for k, val in m["files"].items() if k.startswith(key + "/")
            }
            need(expected and inventory(dest) == expected, "content_mismatch")
            validate(dest, key)
    need(
        m["batch"] == row["batch"]
        and m["scope"] == row["scope"]
        and m["complete"]
        and not m["failed"]
        and set(m["sources"]) == set(SCOPES[row["scope"]]),
        "bad_manifest",
    )
    if target == "cluster":
        from evidence import extract

        for key, name in SQL.items():
            proof = m["sources"][key].get("evidence")
            need(
                proof
                and proof.get("presenceChecked")
                and extract(stage / key / name, key) == proof,
                "evidence_mismatch",
            )
    return m


def bundle(stage, m, job, role, settings):
    target = job["target"]
    resources = {}
    if role == "linux":
        need(target == "cluster", "wrong_target")
        parts = ("mariadb",)
    elif target == "cluster":
        parts = (*GAME, "sqlite", "mysql", "players")
        resources = json.loads((stage / "resources/release-index.json").read_bytes())
        need(
            resources
            and all(m["files"]["resources/" + k][1] == value for k, value in resources.items()),
            "artifact_hash",
        )
    else:
        parts = (target, "sqlite") if target == "login" else (target,)
    files = {n: d for n, d in m["files"].items() if n.split("/", 1)[0] in parts}
    if resources:
        for key in settings.get("restoreConfigs", []):
            name = "resources/" + key
            files[name] = m["files"][name]
    meta = json.dumps(
        dict(job=job["job"], files=files, index=resources), separators=(",", ":")
    ).encode()
    return files, meta


def send_stream(stream, head, stage, files, meta):
    head["bytes"] = sum(d[0] for d in files.values()) + len(meta)
    stream.write(json.dumps(head).encode() + b"\n")
    with gzip.GzipFile(fileobj=stream, mode="wb", compresslevel=1, mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode="w|", bufsize=256 * 1024) as out:
            info = tarfile.TarInfo("recovery-index.json")
            info.size = len(meta)
            out.addfile(info, io.BytesIO(meta))
            for name in files:
                path = stage / name
                need(
                    path.is_file() and path.resolve().is_relative_to(stage.resolve()),
                    "unsafe_member",
                )
                out.add(path, arcname=name, recursive=False)


class Host:
    def __init__(self, remote, role, request):
        self.remote = remote
        self.role = role
        self.side = role + "Recovery"
        self.base = dict(job=request["id"], target=request["part"], role=role)

    def stage(self, stage, m):
        files, meta = bundle(stage, m, self.base, self.role, self.remote.c)
        with subprocess.Popen(
            self.remote.ssh(self.side, "recover"),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        ) as child:
            timer = threading.Timer(2700, child.kill)
            timer.start()
            try:
                with child.stdin:
                    send_stream(child.stdin, dict(self.base, action="stage"), stage, files, meta)
                output = child.stdout.read(4096)
                if child.wait():
                    code = re.search(rb"incomplete ([a-z_0-9]{2,64})\s*$", child.stderr.read(4096))
                    raise RuntimeError(code[1].decode() if code else "staging_failed")
                self.verify(output, "staged")
            finally:
                timer.cancel()
                if child.poll() is None:
                    child.kill()

    def verify(self, payload, expected):
        state = json.loads(payload)
        need(
            all(state[k] == value for k, value in self.base.items())
            and state["stage"] in expected.split(),
            "wrong_receipt",
        )
        return state

    def call(self, action, expected):
        payload = json.dumps(dict(self.base, action=action)).encode() + b"\n"
        return self.verify(self.remote.call(self.side, "recover", payload, timeout=1200), expected)


def switch(game, linux, guard, report):
    touched = []
    started = False
    releasing = False
    try:
        report("protect")
        if linux:
            guard("recovery-gate")
        touched.append(game)
        game.call("freeze", "protected")
        if linux:
            guard("gate-check")
            touched.append(linux)
            linux.call("freeze", "protected")
        report("apply")
        for host in touched:
            host.call("apply", "applied")
        report("start")
        if linux:
            linux.call("start", "ready")
        started = True
        game.call("start", "ready")
        report("release")
        releasing = True
        for host in reversed(touched):
            host.call("release", "finished")
        if linux:
            guard("recovery-open")
    except Exception as error:
        # Once a release may have succeeded, never replace data behind online users.
        if releasing:
            return "review", reason(error)
        try:
            report("revert")
            if started:
                game.call("quiesce", "applied ready")
            for host in reversed(touched):
                host.call("revert", "reverted unchanged")
            for host in reversed(touched):
                host.call("release", "finished")
            if linux:
                guard("recovery-open")
        except Exception:
            return "review", reason(error)
        return "reverted" if touched else "failed", reason(error)
    return "done", ""


def reserved():
    local = dt.datetime.now(dt.timezone(dt.timedelta(hours=8)))
    return 295 <= local.hour * 60 + local.minute < 390


def restore(v, r, req, report, host=Host):
    need(req["part"] in targets(r.c) and not reserved(), "restore_disabled")
    need(
        re.fullmatch("job_[0-9a-f]{32}", req["id"]) and req["expires"] > time.time(),
        "request_expired",
    )
    row = select(v, req)
    report("read")
    game = host(r, "game", req)
    linux = host(r, "linux", req) if req["part"] == "cluster" else None
    for source in (game, linux):
        if source:
            source.call("check", "checked")
    with tempfile.TemporaryDirectory(dir=v.root / "work", prefix="recovery-") as tmp:
        path = Path(tmp) / "batch"
        m = materialize(v, row, req["part"], path)
        report("transfer")
        game.stage(path, m)
        if linux:
            linux.stage(path, m)
    need(not reserved(), "maintenance_reserved")
    r.preflight("preflight")
    # Confirm that the authorized job is still outstanding, before touching any live file.
    need(json.loads(r.call("linux", "confirm-restore")) == req, "request_changed")

    def guard(command):
        r.call("linux", command, req["id"].encode(), timeout=60)

    return switch(game, linux, guard, report)


def handle(v, remote, req, state, save):
    record = {k: req[k] for k in ("id", "part", "batch", "operator", "reason", "requestedAt")}
    record.update(state="running", started=now())
    state["recovery"] = record
    state.update(lastAction="restore", lastAttempt=now())
    journal = v.root / "recovery-log"
    journal.mkdir(exist_ok=True)
    receipt = journal / (req["id"] + ".json")
    need(not receipt.exists(), "duplicate_recovery")

    def checkpoint(step):
        record.update(step=step, updated=now())
        atomic(receipt, record)
        save()
        with contextlib.suppress(Exception):
            remote.call("linux", "progress", json.dumps({"recovery": record}).encode(), timeout=12)

    checkpoint("checking")
    try:
        result, error = restore(v, remote, req, checkpoint)
    except Exception as exc:
        result, error = "failed", reason(exc)
    record.update(state=result, error=error, finished=now())
    state["ack"] = req["id"]
    checkpoint(result)

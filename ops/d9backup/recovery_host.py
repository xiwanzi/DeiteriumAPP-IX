"""Forced command for a dedicated, locally scoped recovery account. No shell."""

import contextlib
import gzip
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.request
import uuid
from pathlib import Path

from recovery_sql import Data, scan
from vault import GAME, SQL, atomic, inventory, need, reason, unpack, validate, now, sha

HERE = Path(__file__).resolve().parent


@contextlib.contextmanager
def exclusive(file):
    with file.open("a+b") as f:
        if os.name == "nt":
            import msvcrt

            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def wait(test, limit, error):
    until = time.monotonic() + limit
    while not test():
        need(time.monotonic() < until, error)
        time.sleep(1)


def marker(c, action):
    folder = Path(c["nodes"]["velocity"]) / "plugins" / "deuterium-gateway"
    token = uuid.uuid4().hex
    ack = folder / "d9-recovery-accepted"
    tmp = folder / ("msg-" + token)
    tmp.write_text(action + " " + token, encoding="ascii")
    os.replace(tmp, folder / "d9-recovery")
    wait(
        lambda: ack.is_file() and ack.read_text(encoding="ascii").strip() == token,
        8,
        "gateway_not_acknowledged",
    )


class Game:
    def __init__(self, config, target, work):
        import window

        self.c = read(HERE / "game.json")
        self.panel = window.Panel(self.c)
        self.target = target
        self.nodes = list(GAME) if target == "cluster" else [target]
        self.work = work
        self.configs = config.get("configs", [])
        self.active = HERE / "restore-active.json"

    def plan(self, index):
        import recovery_files
        import window

        need(not window.STATE.exists() and not self.active.exists(), "busy_window")
        recovery_files.prepare(self.c, self.target, self.work, index, self.configs)

    def freeze(self):
        import window

        need(not self.active.exists() and not window.STATE.exists(), "busy_window")
        status = self.panel.status()
        need(all(status[n] == 3 and self.panel.ready(n) for n in self.nodes), "node_not_ready")
        need(all(window.online(window.PORTS[n]) == 0 for n in self.nodes), "players_online")
        if self.target == "cluster":
            window.empty(self.c, self.nodes)
        # From here to open, even a watchdog must leave this job alone.
        atomic(self.active, {"id": self.work.name, "target": self.target})
        marker(self.c, self.target)
        need(all(window.online(window.PORTS[n]) == 0 for n in self.nodes), "players_online")
        if self.target == "cluster":
            window.empty(self.c, self.nodes)
        for n in self.nodes:
            self.panel.say(n, "管理员正在恢复备份，本服将暂时维护。")
            self.panel.send(n, "command")
        need(all(window.online(window.PORTS[n]) == 0 for n in self.nodes), "players_online")
        self.stop()

    def stop(self):
        current = self.panel.status()
        for n in self.nodes:
            need(current[n] in (0, 3), "node_transition")
            if current[n] == 3:
                self.panel.send(n, "stop")
        wait(self.stopped, 120, "stop_timeout")

    def stopped(self):
        current = self.panel.status()
        return all(current[n] == 0 for n in self.nodes)

    def start(self):
        import window

        current = self.panel.status()
        for n in self.nodes:
            if current[n] == 0:
                self.panel.send(n, "open")
            else:
                need(current[n] == 3, "node_transition")

        def ready():
            states = self.panel.status()
            try:
                return all(states[n] == 3 and self.panel.ready(n) for n in self.nodes)
            except (OSError, ValueError):
                return False

        wait(ready, 240, "restart_pending")
        if self.target == "cluster":
            window.empty(self.c, self.nodes)

    def release(self):
        if self.active.exists():
            need(read(self.active)["id"] == self.work.name, "other_owner")
            marker(self.c, "open")
            self.active.unlink()


class Linux:
    # Only the fixed Go service may be stopped. The SSH receiver and
    # recovery journal remain outside the database being restored.
    def __init__(self, config, target, work):
        need(target == "cluster", "wrong_target")
        self.active = Path(config["root"]) / "restore-active.json"
        self.work = work

    def plan(self, index):
        need(not self.active.exists(), "busy_window")

    def freeze(self):
        gate = read(Path("/var/lib/deuterium/d9-backup/recovering.json"))
        need(gate["id"] == self.work.name and not self.active.exists(), "other_owner")
        need(self.system("is-active"), "backend_offline")
        atomic(self.active, {"id": self.work.name})
        self.stop()

    def system(self, action):
        return (
            subprocess.run(
                ["sudo", "-n", "/usr/bin/systemctl", action, "deuterium.service"],
                timeout=90,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            ).returncode
            == 0
        )

    def stopped(self):
        status = subprocess.run(
            ["sudo", "-n", "/usr/bin/systemctl", "is-active", "deuterium.service"],
            capture_output=True,
            timeout=20,
        )
        return status.returncode == 3 and status.stdout.strip() == b"inactive"

    def stop(self):
        need(self.system("stop") and self.stopped(), "backend_stop_failed")

    def start(self):
        need(self.system("start"), "backend_start_failed")

        def healthy():
            request = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            try:
                with request.open("http://127.0.0.1:8080/health/ready", timeout=3) as res:
                    return res.status == 200
            except OSError:
                return False

        wait(healthy, 60, "backend_offline")

    def release(self):
        if self.active.exists():
            need(read(self.active)["id"] == self.work.name, "other_owner")
            self.active.unlink()


def receive(config, work, header, stream):
    reserve = int(config.get("reserveGiB", 16)) * 1024**3
    limit = int(header["bytes"])
    need(reserve >= 1024**3 and 0 < limit <= shutil.disk_usage(work).free - reserve, "low_space")
    destination = work / "input"
    destination.mkdir()
    with gzip.GzipFile(fileobj=stream, mode="rb") as src:
        unpack(src, destination, limit)
        while src.read(1024 * 1024):
            pass
    index = destination / "recovery-index.json"
    need(index.stat().st_size <= 64 * 1024**2, "index_limit")
    index.rename(work / index.name)
    manifest = read(work / index.name)
    need(
        manifest["job"] == header["job"] and manifest["files"] == inventory(destination),
        "content_mismatch",
    )
    return manifest


def execute(c, header, stream, factory=None):
    job, target, action = (header[k] for k in ("job", "target", "action"))
    role = c["role"]
    need(role in ("game", "linux") and role == header["role"], "wrong_host")
    need(
        re.fullmatch(r"job_[0-9a-f]{32}", job)
        and target in (*GAME, "cluster")
        and target in c["targets"],
        "restore_disabled",
    )
    root = Path(c["root"])
    need(root.is_absolute() and root.resolve(strict=True) == root and root.is_dir(), "invalid_root")
    work = root / job
    statefile = work / "job.json"
    kind = "mysql" if role == "game" else "mariadb"
    with exclusive(root / "restore.lock"):
        need(not work.exists() or work.resolve() == work, "bad_layout")
        engine = (factory or (Game if role == "game" else Linux))(c, target, work)
        db = Data(kind, c["database"]) if target == "cluster" else None
        source = work / "input" / kind / SQL[kind]
        before = work / "original.sql.gz"
        if action == "check":
            # This command never enters maintenance, sends console commands, or changes the game.
            need(not engine.active.exists(), "busy_window")
            if db:
                db.check()
            if role == "game":
                from recovery_files import maps

                states = engine.panel.status()
                for n in engine.nodes:
                    need(states[n] == 3 and engine.panel.ready(n), "node_not_ready")
                    for live in maps(engine.c, n):
                        need(os.stat(live).st_dev == os.stat(root).st_dev, "different_volume")
            else:
                need(engine.system("is-active"), "backend_offline")
                need(db.targets, "no_business_tables")
            return dict(job=job, role=role, target=target, stage="checked")
        if action == "stage":
            work.mkdir()
            state = dict(job=job, target=target, role=role)
        else:
            state = read(statefile)
            need(
                (state["job"], state["target"], state["role"]) == (job, target, role),
                "job_mismatch",
            )

        def step(stage):
            state.update(stage=stage, at=now())
            atomic(statefile, state)

        def owner():
            need(engine.active.exists() and read(engine.active)["id"] == job, "other_owner")

        if action == "stage":
            step("receiving")
            manifest = receive(c, work, header, stream)
            if db:
                validate(source.parent, kind)
                scan(source, kind)
                db.check()
                need(
                    shutil.disk_usage(work).free
                    > int(c.get("reserveGiB", 16)) * 1024**3 + source.stat().st_size,
                    "low_space",
                )
            engine.plan(manifest.get("index"))
            step("staged")
        elif action == "freeze":
            need(state["stage"] == "staged", "bad_phase")
            step("freezing")
            engine.freeze()
            owner()
            if db:
                db.export(before)
                state["expected"] = db.prepare(source, before, work)
                state["writeHash"] = sha(work / "transaction.sql.gz")
                state["safetyHash"] = sha(before)
                need(
                    shutil.disk_usage(work).free
                    > int(c.get("reserveGiB", 16)) * 1024**3 + before.stat().st_size * 3,
                    "low_space",
                )
            step("protected")
        elif action == "apply":
            owner()
            need(state["stage"] == "protected" and engine.stopped(), "not_stopped")
            step("applying")
            if role == "game":
                from recovery_files import switch

                switch(work, target != "cluster")
            if db:
                need(
                    state["writeHash"] == sha(work / "transaction.sql.gz")
                    and state["safetyHash"] == sha(before),
                    "staging_changed",
                )
                step("writing")
                state["tables"] = db.apply(source, before, work, state["expected"])
            step("applied")
        elif action == "start":
            owner()
            need(state["stage"] == "applied", "bad_phase")
            engine.start()
            step("ready")
        elif action == "quiesce":
            owner()
            need(state["stage"] in ("applied", "ready"), "bad_phase")
            engine.stop()
        elif action == "revert":
            if not engine.active.exists() and state["stage"] in ("staged", "freezing"):
                step("unchanged")
            else:
                owner()
                need(
                    state["stage"]
                    in ("freezing", "protected", "applying", "writing", "applied", "ready"),
                    "bad_phase",
                )
                if state["stage"] in ("applying", "writing", "applied", "ready"):
                    if not engine.stopped():
                        engine.stop()
                    if db and state["stage"] in ("writing", "applied", "ready"):
                        need(state["safetyHash"] == sha(before), "safety_changed")
                        undo = work / "undo"
                        undo.mkdir()
                        db.apply(before, before, undo)
                    if role == "game":
                        from recovery_files import revert

                        revert(work)
                engine.start()
                step("reverted")
        elif action == "release":
            need(state["stage"] in ("reverted", "unchanged", "ready"), "bad_phase")
            engine.release()
            step("finished")
        else:
            raise ValueError("unsupported_action")
        return {k: state[k] for k in ("job", "target", "role", "stage", "at")}


if __name__ == "__main__":
    try:
        need(os.environ.get("SSH_ORIGINAL_COMMAND") == "recover", "forced_command")
        head = json.loads(sys.stdin.buffer.readline(4096))
        print(json.dumps(execute(read(HERE / "recovery.json"), head, sys.stdin.buffer)))
    except Exception as error:
        print("incomplete", reason(error), file=sys.stderr)
        raise SystemExit(1)

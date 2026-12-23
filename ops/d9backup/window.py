"""Local recovery owner. Only an announced, armed daily window may disconnect players."""

import atexit
import contextlib
import http.cookiejar
import threading
import json
import os
import socket
import subprocess
import time
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

import calendar6
from game import NODES, metadata
from vault import atomic, need

ROOT = Path(__file__).resolve().parent
STATE = ROOT / "window.json"
PORTS = dict(login=25565, mek=25572, amiya=25566, odyssey=25567)


def online(port):
    def number(s):
        value = 0
        for k in range(5):
            b = s.recv(1)[0]
            value |= (b & 127) << (7 * k)
            if b < 128:
                return value
        raise ValueError("bad_ping")

    with socket.create_connection(("127.0.0.1", port), timeout=4) as s:
        packet = b"\0\xff\x05\x09" + b"127.0.0.1" + port.to_bytes(2, "big") + b"\x01"
        s.sendall(bytes([len(packet)]) + packet + b"\x01\x00")
        need(number(s) < 2097152 and number(s) == 0, "ping_format")
        n = number(s)
        need(0 < n < 2097152, "ping_length")
        with s.makefile("rb") as f:
            return json.loads(f.read(n))["players"]["online"]


# Sync commits the payload and the READY -> OFFLINE transition in the same
# transaction. Only explicit operations (e.g. restores) have a save receipt.
SESSION_ID = "CONCAT(HEX(s.uuid),':',HEX(s.inventory_domain),':',HEX(s.node_id),':',HEX(s.epoch))"
ACTIVE_SQL = (
    "SELECT CASE WHEN s.phase='READY' AND s.operation_id IS NULL "
    "AND COALESCE(s.failure_code,'')='' AND s.lease_until>UNIX_TIMESTAMP() THEN "
    + SESSION_ID + " ELSE 'unsettled' END FROM minecraft.dc_sync_sessions s WHERE s.phase<>'OFFLINE'"
)
SAVED_SQL = (
    "SELECT " + SESSION_ID + " FROM minecraft.dc_sync_sessions s "
    "JOIN minecraft.player_data p ON p.uuid=s.uuid "
    "WHERE s.phase='OFFLINE' AND s.lease_until=0 AND s.operation_id IS NULL "
    "AND COALESCE(s.failure_code,'')='' AND OCTET_LENGTH(p.player_nbt)>0"
)


def active_sessions(db):
    sessions = set(metadata(db, ACTIVE_SQL).split())
    need("unsettled" not in sessions, "sync_busy")
    return sessions


def verify_sessions(db, sessions):
    if sessions:
        saved = set(metadata(db, SAVED_SQL).split())
        need(sessions <= saved, "save_unconfirmed")


def empty(c, running):
    ports = [25564] + [PORTS[n] for n in running]
    need(all(online(port) == 0 for port in ports), "players_online")
    leases = metadata(
        c["database"],
        "SELECT COUNT(*) FROM minecraft.dc_sync_sessions WHERE phase<>'OFFLINE';"
        "SELECT COUNT(*) FROM deuterium_pve.mmo_quest_players WHERE lease_until>UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000",
    )
    need(leases.split() == ["0", "0"], "live_sessions")
    time.sleep(0.5)
    for line in subprocess.check_output(
        ["netstat", "-an", "-p", "TCP"], timeout=10
    ).splitlines():
        row = line.split()
        if len(row) >= 4 and row[3] in (b"ESTABLISHED", b"SYN_RECEIVED"):
            need(int(row[1].rsplit(b":", 1)[1]) not in ports, "connections")


class Panel:
    def __init__(self, c):
        self.c = c
        self.panel = c["panel"]
        self.secret = Path(self.panel["keyFile"]).read_text().strip()
        url = urllib.parse.urlsplit(self.panel["url"])
        need(
            (
                url.scheme == "https"
                or (url.scheme == "http" and url.hostname == "127.0.0.1")
            )
            and not url.query
            and not url.username,
            "panel_origin",
        )
        self.http = urllib.request.build_opener(
            urllib.request.ProxyHandler({}), NoRedirect(),
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()),
        )
        self.auth_lock = threading.Lock()
        self.token = None

    def request(self, path, params, body=None):
        base = self.panel["url"].rstrip("/")
        query = urllib.parse.urlencode(params)
        req = urllib.request.Request(
            base + "/api/" + path + ("?" + query if query else ""),
            data=json.dumps(body).encode("utf8") if body else None,
            headers={"Origin": base, "Referer": base + "/", "X-Requested-With": "XMLHttpRequest",
                     "Content-Type": "application/json", "Accept": "application/json"},
        )
        with self.http.open(req, timeout=10) as res:
            result = json.load(res)
        need(result["status"] == 200, "panel_rejected")
        return result["data"]

    def logout(self):
        with contextlib.suppress(Exception):
            self.request("auth/logout", {"token": self.token})

    def api(self, path, **kw):
        params = dict(daemonId=self.panel["daemon"], **kw)
        if self.panel.get("user"):
            with self.auth_lock:
                if self.token is None:
                    self.request("auth/login", {}, dict(username=self.panel["user"], password=self.secret))
                    token = self.request("auth/token", {})
                    need(isinstance(token, str) and token, "panel_no_token")
                    self.token = token
                    atexit.register(self.logout)
            params["token"] = self.token
        else:
            params["apikey"] = self.secret
        return self.request(path, params)

    def status(self):
        records = None
        if not self.panel.get("user"):
            rows = self.api("service/remote_service_instances", page=1, page_size=100)["data"]
            records = {r["instanceUuid"]: r for r in rows}
        result = {}
        for n in NODES:
            # Unavailable/moved entries block capture, but cannot block recovery of other nodes.
            try:
                uid = self.panel["ids"][n]
                r = self.api("instance/", uuid=uid) if records is None else records[uid]
                need(r.get("instanceUuid", uid) == uid, "wrong_instance")
                match = (
                    Path(r["config"]["cwd"]).resolve()
                    == Path(self.c["nodes"][n]).resolve()
                )
                result[n] = r["status"] if match else -1
            except (KeyError, OSError, TypeError, ValueError, AttributeError):
                result[n] = -1
        return result

    def say(self, node, text):
        self.api(
            "protected_instance/command",
            uuid=self.panel["ids"][node],
            command="say " + text,
        )

    def ready(self, node):
        online(PORTS[node])
        log = Path(self.c["nodes"][node]) / "logs/latest.log"
        with log.open("rb") as f:
            return b"Done (" in f.read(12 * 1024 * 1024)

    def send(self, node, action):
        params = {"command": "save-all flush"} if action == "command" else {}
        self.api("protected_instance/" + action, uuid=self.panel["ids"][node], **params)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def gateway(c, mode, until):
    folder = Path(c["nodes"]["velocity"]) / "plugins/deuterium-gateway"
    token = uuid.uuid4().hex
    path = folder / "d9-maintenance"
    tmp = folder / ("msg-" + token)
    tmp.write_text(f"{mode} {int(until)} {token}", encoding="ascii")
    os.replace(tmp, path)
    ack = folder / "d9-accepted"
    for _ in range(50):
        if ack.exists() and ack.read_text().strip() == token:
            return
        time.sleep(0.1)
    raise RuntimeError("gateway_not_acknowledged")


def preflight(c, panel, manual=False):
    need(not STATE.exists() and not (ROOT/"restore-active.json").exists(), "busy_window")
    stamp = ROOT / "watchdog.ok"
    need(
        stamp.is_file() and 0 <= time.time() - stamp.stat().st_mtime < 150,
        "watchdog_missing",
    )
    before = panel.status()
    need(
        set(before) == set(NODES) and all(v in (0, 3) for v in before.values()),
        "node_transition",
    )
    running = [n for n in NODES if before[n] == 3]
    need(running, "no_servers")
    online(25564)
    for n in running:
        online(PORTS[n])
    if manual:
        empty(c, running)
    gateway(c, "probe", time.time() + 12)
    return running


@contextlib.contextmanager
def owner(state):
    if state != STATE:
        yield
        return
    import msvcrt

    with (ROOT / "restart.lock").open("a+b") as fd:
        fd.seek(0)
        msvcrt.locking(fd.fileno(), msvcrt.LK_NBLCK, 1)
        yield


def resume(panel, state=STATE, expired=False):
    with owner(state):
        if not state.exists():
            return
        record = json.loads(state.read_text(encoding="utf8"))
        if expired and record["deadline"] > time.time():
            return
        pending = list(record["stopping"])
        until = time.monotonic() + (0 if expired else 165)
        tried = set()
        while pending:
            current = panel.status()
            left = []
            for n in pending:
                try:
                    if current[n] == 3 and (
                        not hasattr(panel, "ready") or panel.ready(n)
                    ):
                        continue
                    if current[n] == 0 and n not in tried:
                        tried.add(n)
                        panel.send(n, "open")
                except Exception:
                    pass
                left.append(n)
            # Re-read once for panels whose Open action completes synchronously.
            if left:
                after = panel.status()

                def up(n):
                    try:
                        return after[n] == 3 and (
                            not hasattr(panel, "ready") or panel.ready(n)
                        )
                    except Exception:
                        return False

                left = [n for n in left if not up(n)]
            pending = left
            record.update(stopping=pending, deadline=0)
            atomic(state, record)
            if not pending:
                break
            if time.monotonic() >= until:
                raise RuntimeError("restart_pending")
            time.sleep(2)
        if state == STATE:
            gateway(panel.c, "open", time.time() + 10)
        state.unlink(missing_ok=True)


def pause(panel, c, state=STATE, guard=empty, daily=False):
    need(not state.exists(), "busy_window")
    if state == STATE:
        running = preflight(c, panel, not daily)
    else:
        running = [n for n, v in panel.status().items() if v == 3]
    now = time.time()
    if daily:
        need(calendar6.confirmed(now), "notice_missing")
        need(sorted(running) == calendar6.read()["nodes"], "changed_nodes")
    else:
        guard(c, running)
    epoch = calendar6.target(now) if daily else now
    record = {"deadline": epoch + 1200, "stopping": []}
    atomic(state, record)
    try:
        # Proxy disconnects only after blocking login and server switches.
        active = active_sessions(c["database"]) if state == STATE else set()
        if state == STATE:
            if daily:
                calendar6.started()
            gateway(c, "daily" if daily else "hold", epoch + 1800)
        until = time.monotonic() + (90 if daily else 0)
        while True:
            try:
                guard(c, running)
                break
            except Exception:
                if time.monotonic() >= until:
                    raise
                time.sleep(2)
        if active:
            verify_sessions(c["database"], active)
        for n in running:
            panel.send(n, "command")
        guard(c, running)
        for n in running:
            record["stopping"].append(n)
            atomic(state, record)
            panel.send(n, "stop")
        until = time.monotonic() + 90
        while any(panel.status().values()):
            need(time.monotonic() < until, "stop_timeout")
            time.sleep(2)
    except Exception:
        resume(panel, state)
        raise


def stopped(panel):
    record = json.loads(STATE.read_text(encoding="utf8"))
    need(
        record["deadline"] > time.time() + 15 and not any(panel.status().values()),
        "window_closed",
    )


if __name__ == "__main__":
    try:
        cfg = json.loads((ROOT / "game.json").read_text(encoding="utf-8-sig"))
        (ROOT / "watchdog.ok").touch()
        if (ROOT/"restore-active.json").exists():
            raise SystemExit(0)
        if STATE.exists():
            resume(Panel(cfg), expired=True)
        elif calendar6.PLAN.exists():
            calendar6.countdown(Panel(cfg))
    except Exception:
        raise SystemExit(1) from None

"""Short maintenance window owned by the game machine. No force-stop or player kick."""

import json
import socket
import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path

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


def empty(c, running):
    ports = [25564] + [PORTS[n] for n in running]
    need(all(online(port) == 0 for port in ports), "players_online")
    leases = metadata(
        c["database"],
        "SELECT COUNT(*) FROM minecraft.dc_sync_sessions WHERE phase<>'OFFLINE' AND lease_until>UNIX_TIMESTAMP();"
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
            urllib.request.ProxyHandler({}), NoRedirect()
        )

    def api(self, path, **kw):
        query = urllib.parse.urlencode(
            dict(apikey=self.secret, daemonId=self.panel["daemon"], **kw)
        )
        with self.http.open(
            self.panel["url"].rstrip("/") + "/api/" + path + "?" + query, timeout=10
        ) as res:
            result = json.load(res)
        need(result["status"] == 200, "panel_rejected")
        return result["data"]

    def status(self):
        rows = self.api("service/remote_service_instances", page=1, page_size=100)[
            "data"
        ]
        records = {r["instanceUuid"]: r for r in rows}
        result = {}
        for n in NODES:
            r = records[self.panel["ids"][n]]
            need(
                Path(r["config"]["cwd"]).resolve()
                == Path(self.c["nodes"][n]).resolve(),
                "instance_mismatch",
            )
            result[n] = r["status"]
        return result

    def send(self, node, action):
        params = {"command": "save-all flush"} if action == "command" else {}
        self.api("protected_instance/" + action, uuid=self.panel["ids"][node], **params)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def resume(panel, state=STATE, expired=False):
    if not state.exists():
        return
    record = json.loads(state.read_text(encoding="utf8"))
    if expired and record["deadline"] > time.time():
        return
    # Write the intent before each stop. Never start an originally stopped node.
    names = record["stopping"]
    statuses = panel.status()
    for name in names:
        if statuses[name] == 0:
            panel.send(name, "open")
    # MCSManager starts asynchronously. Retry only unresolved starts.
    until = time.monotonic() + 60
    while names:
        current = panel.status()
        names = [n for n in names if current[n] != 3]
        if time.monotonic() >= until and names:
            record.update(deadline=0, stopping=names)
            atomic(state, record)
            raise RuntimeError("restart_pending")
        if names:
            time.sleep(2)
    state.unlink(missing_ok=True)


def pause(panel, c, state=STATE, guard=empty):
    need(not state.exists(), "busy_window")
    if state == STATE:
        stamp = ROOT / "watchdog.ok"
        need(
            stamp.is_file() and time.time() - stamp.stat().st_mtime < 150,
            "watchdog_missing",
        )
    before = panel.status()
    need(
        set(before) == set(NODES) and all(v in (0, 3) for v in before.values()),
        "node_transition",
    )
    running = [n for n in NODES if before[n] == 3]
    guard(c, running)
    record = {"deadline": time.time() + 900, "stopping": []}
    atomic(state, record)
    try:
        for n in running:
            panel.send(n, "command")
        guard(c, running)
        for n in running:
            record["stopping"].append(n)
            atomic(state, record)
            panel.send(n, "stop")
        until = time.monotonic() + 75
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
    # Local recovery task, independent of the coordinator and its network link.
    try:
        cfg = json.loads((ROOT / "game.json").read_text(encoding="utf-8-sig"))
        if STATE.exists():
            resume(Panel(cfg), expired=True)
        (ROOT / "watchdog.ok").touch()
    except Exception:
        raise SystemExit(1) from None

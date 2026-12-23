"""SSH-only mailbox shared with the existing Go backend. Python 3.6+."""

import datetime
import json
import os
import re
import sys
import time
import urllib.request
import uuid
from pathlib import Path

root = Path("/var/lib/deuterium/d9-backup")


def save(name, value):
    tmp = root / (uuid.uuid4().hex + ".tmp")
    with tmp.open("x", encoding="utf8") as f:
        json.dump(value, f, ensure_ascii=False)
    tmp.chmod(0o640)
    os.replace(str(tmp), str(root / name))


def read(name):
    path = root / name
    return json.loads(path.read_text(encoding="utf8")) if path.exists() else {}


def main(command):
    if command == "preflight":
        req = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with req.open("http://127.0.0.1:8080/internal/d9-gate", timeout=4) as res:
            if res.read(100) != b"open":
                raise ValueError()
        return {}
    if command == "confirm-restore":
        current=read("request.json")
        http=urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with http.open("http://127.0.0.1:8080/internal/d9-confirm-restore",timeout=10) as res:
            if current.get("action")!="restore" or res.read(100).decode()!=current.get("id"):
                raise ValueError()
        return current
    if command == "request":
        return read("request.json")
    if command == "progress":
        progress=json.loads(sys.stdin.buffer.read(8192))
        data=read("status.json")
        if not data:
            return {}
        data["updated"]=datetime.datetime.now(datetime.timezone.utc).isoformat()
        data["runningAction"]=progress.get("action","restore")
        record=progress.get("recovery")
        if record and record.get("id")==read("request.json").get("id"):
            data["recovery"]=record
        save("status.json",data)
        return {}
    if command == "status":
        data = json.loads(sys.stdin.buffer.read(524289))
        if not isinstance(data, dict) or len(json.dumps(data)) > 524288:
            raise ValueError()
        save("status.json", data)
        request = read("request.json")
        if request.get("id") and data.get("ack") == request["id"]:
            (root / "request.json").unlink()
    elif command in ("gate", "ungate", "gate-check","recovery-gate","recovery-open"):
        key = sys.stdin.buffer.read(100).decode()
        if not re.fullmatch("[a-zA-Z0-9_-]{1,80}", key):
            raise ValueError()
        recovery=read("recovering.json")
        if recovery and (recovery.get("id")!=key or command in ("gate","ungate")):
            raise ValueError()
        if command in ("recovery-gate","recovery-open"):
            request=read("request.json")
            if request.get("id")!=key or request.get("action")!="restore" or request.get("part")!="cluster":
                raise ValueError()
            if command=="recovery-open":
                if recovery:
                    (root/"recovering.json").unlink()
                return {}
            save("recovering.json",dict(id=key))
        old = read("gate.json")
        if old.get("until", 0) > time.time() and old.get("id") != key:
            raise ValueError()
        if command == "ungate":
            if old.get("id") == key:
                save("gate.json", {})
            return {}
        if command == "gate":
            save("gate.json", dict(id=key, until=int(time.time()) + 1800))
        req = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for i in range(25):
            with req.open("http://127.0.0.1:8080/internal/d9-gate", timeout=4) as res:
                if res.read(100).decode() == key:
                    return {}
            time.sleep(1)
        raise ValueError()
    else:
        raise ValueError()
    return {}


if __name__ == "__main__":
    try:
        print(json.dumps(main(os.environ["SSH_ORIGINAL_COMMAND"])))
    except Exception:
        sys.exit(1)

"""Beijing maintenance clock. Only the source machine emits public chat."""

import datetime as dt
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from vault import atomic, need

ZONE = dt.timezone(dt.timedelta(hours=8))
PLAN = Path(__file__).resolve().with_name("announcements.json")
OFFSETS = (3600, 1800, 600, 300, 60, 30, *range(10, 0, -1))


def target(t):
    return (
        dt.datetime.fromtimestamp(t, ZONE)
        .replace(hour=6, minute=0, second=0, microsecond=0)
        .timestamp()
    )


def read(plan=PLAN):
    return json.loads(plan.read_text(encoding="utf8")) if plan.exists() else {}


def arm(nodes, at, plan=PLAN):
    start = target(at)
    need(0 < start - at <= 4200, "outside_notice_window")
    record = read(plan)
    if record.get("start") != start:
        need(at < start - OFFSETS[0], "first_notice_missed")
        record = {"start": start, "sent": {}, "nodes": sorted(nodes)}
    need(
        not record.get("cancel") and record["nodes"] == sorted(nodes), "plan_cancelled"
    )
    if not plan.exists() or read(plan).get("start") != start:
        atomic(plan, record)
    atomic(plan.with_suffix(".heartbeat"), {"checked": at})


def message(left):
    duration = f"{left // 60} 分钟" if left >= 60 else f"{left} 秒"
    if left == 3600:
        duration = "1 小时"
    return f"例行维护 06:00～06:30（北京时间），{duration}后保存数据并下线，请提前结束交易。完成后提前开放。"


def broadcast(panel, nodes, text):
    with ThreadPoolExecutor(max_workers=4) as pool:
        tasks = [pool.submit(panel.say, n, text) for n in nodes]
        return [n for n, t in zip(nodes, tasks) if not t.exception()]


def cancel(panel, plan=PLAN):
    record = read(plan)
    if not record or record.get("cancel") or record["start"] != target(time.time()):
        return
    record["cancel"] = True
    atomic(plan, record)
    if record["sent"]:
        broadcast(panel, record["nodes"], "今日例行维护已取消，游戏服务继续运行。")


def announce(panel, at, plan=PLAN):
    record = read(plan)
    if not record or record.get("cancel") or record["start"] != target(at):
        return
    left = int(record["start"]) - int(at)
    if left not in OFFSETS:
        return
    if at - read(plan.with_suffix(".heartbeat")).get("checked", 0) > 110:
        cancel(panel, plan)
        return
    nodes = [n for n in record["nodes"] if n not in record["sent"].get(str(left), [])]
    if not nodes:
        return
    ok = broadcast(panel, nodes, message(left))
    record = read(plan)
    if record.get("cancel"):
        return
    record["sent"].setdefault(str(left), []).extend(ok)
    atomic(plan, record)
    if len(ok) != len(nodes):
        cancel(panel, plan)


def confirmed(at, plan=PLAN):
    rec = read(plan)
    return (
        rec.get("start") == target(at)
        and not rec.get("cancel")
        and 0 <= at - rec["start"] < 60
        and at - read(plan.with_suffix(".heartbeat")).get("checked", 0) < 110
        and all(
            sorted(set(rec["sent"].get(str(n), []))) == rec["nodes"] for n in OFFSETS
        )
    )


def started():
    record = read()
    record["started"] = True
    atomic(PLAN, record)


def check_missed(panel, at, plan=PLAN):
    record = read(plan)
    if (
        record.get("start") == target(at)
        and at >= record["start"] + 60
        and not record.get("started")
        and not record.get("cancel")
    ):
        cancel(panel, plan)


def countdown(panel):
    # The minute watchdog wakes before each boundary. Stay local for the final minute.
    t = time.time()
    check_missed(panel, t)
    rec = read()
    if rec.get("start") != target(t) or rec.get("cancel"):
        return
    due = sorted(
        rec["start"] - n for n in OFFSETS if t - 0.95 <= rec["start"] - n <= t + 60
    )
    if not due:
        return
    end = rec["start"] if due[0] >= rec["start"] - 60 else due[0]
    for offset in OFFSETS:
        at = rec["start"] - offset
        if at < t - 0.95 or at > end:
            continue
        time.sleep(max(0, at - time.time()))
        announce(panel, time.time())

"""Windows source. The SSH account may request only fixed exports, never a shell."""

import gzip
import json
import os
import re
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

import yaml

HERE = Path(__file__).resolve().parent
NODES = ("login", "amiya", "odyssey", "mek")
ROLES = {
    "sync": "minecraft",
    "xconomy": "minecraft",
    "core": "deuterium_core_v2_test",
    "mail": "deuterium_mail_v2_test",
}
TABLES = {
    "minecraft": "player_data backpack_data dc_sync_sessions dc_sync_save_receipts xconomy xconomy_dc_ledger d9_team_warehouses d9_team_inventory_receipts d9_team_state d9_team_payments d9_team_payouts fxeasy_ledger_v3 fxeasy_market_tape_v3 fxeasy_tx_receipts",
    "deuterium_core_v2_test": "dc_schema dc_players dc_items dc_commands dc_outbox",
    "deuterium_mail_v2_test": "mails attachments mail_deliveries mail_claim_operation_bindings mail_delivery_operations mail_delivery_items",
    "deuterium_pve": "mmo_item_deliveries mmo_item_holds mmo_item_instances mmo_item_jobs mmo_item_schema mmo_item_stock_moves mmo_item_templates mmo_item_work mmo_player_xp_rewards mmo_quest_content mmo_quest_operations mmo_quest_players mmo_quest_schema mmo_shop_accounts mmo_shop_orders mmo_weapon_rewards mmo_weapon_rules mmo_weapon_schema mmo_weapon_training mmo_weapons pve_authority pve_catalog pve_completions pve_migrations pve_progress pve_schema pve_transfers",
}
SQLITE = ("deuteriumpvp.sqlite", "confirmed-blueprint-draws.sqlite")


def require(condition, code):
    if not condition:
        raise ValueError(code)


def within(parent, relative):
    p = (parent / relative).resolve(strict=True)
    require(p.is_relative_to(parent.resolve()) and p != parent.resolve(), "unsafe_path")
    return p


def role_schema(node, source):
    def value(key):
        current = data
        for part in source[key].split("."):
            current = current[part]
        return str(current).strip()

    path = within(node, source["file"])
    require(
        path.stat().st_size < 1024**2 and not source.get("schema"), "invalid_source"
    )
    data = yaml.safe_load(path.read_text(encoding="utf-8-sig"))
    require(value("modePath").lower() == "mysql", "storage_mode")
    host, port, name = (value(k) for k in ("hostPath", "portPath", "schemaPath"))
    if host.startswith("jdbc:"):
        u = urlsplit(host[5:])
        require(
            host == port == name
            and u.scheme in ("mariadb", "mysql")
            and not u.fragment
            and "@" not in host
            and not re.search(r"(?i)[?&;](user|password|token)=", host),
            "invalid_jdbc",
        )
        host, port, name = u.hostname, str(u.port), u.path.removeprefix("/")
    elif ":" in host:
        host, embedded = host.split(":", 1)
        require(embedded == port, "port_mismatch")
    require(host in ("127.0.0.1", "localhost") and port == "3306", "instance_drift")
    require(name == ROLES[source["role"]], "schema_drift")
    return name


def discover(c):
    db = c["database"]
    require(
        (db["host"], db["port"], db["version"]) == ("127.0.0.1", 3306, "8.0.45"),
        "wrong_instance",
    )
    profiles = {s["role"]: s for s in db["sources"]}
    require(
        profiles.keys() == ROLES.keys() and len(db["sources"]) == len(profiles), "roles"
    )
    nodes = [Path(c["nodes"][n]) for n in NODES]
    require(len({p.resolve() for p in nodes}) == len(NODES), "duplicate_node")
    for node in nodes:
        for profile in profiles.values():
            role_schema(node, profile)
    check = subprocess.run(
        ["java", "-XX:-UsePerfData", str(HERE / "PveSource.java"), *nodes],
        capture_output=True,
        timeout=40,
    )
    require(check.returncode == 0 and check.stdout.strip() == b"OK", "pve_properties")


def mysql_args(db):
    return [
        "--defaults-file=" + db["defaultsFile"],
        "--host=127.0.0.1",
        "--port=3306",
        "--protocol=TCP",
    ]


def metadata(db, sql):
    return (
        subprocess.check_output(
            [db["client"], *mysql_args(db), "-BN", "--execute=" + sql],
            stderr=subprocess.DEVNULL,
            timeout=25,
        )
        .decode()
        .strip()
    )


def check_tables(rows):
    tables = set()
    for row in rows.splitlines():
        schema, name, engine = row.split("\t")
        require(schema in TABLES and engine == "InnoDB", "wrong_engine")
        tables.add((schema, name))
    for schema, names in TABLES.items():
        for name in names.split():
            require((schema, name) in tables, "missing_table_" + name)
    return len(tables)


def inspect(db):
    identity = metadata(db, "SELECT @@server_uuid,@@version,@@port").split("\t")
    require(
        identity[1:] == [db["version"], "3306"] and identity[0] == db["instanceUUID"],
        "wrong_instance",
    )
    names = ",".join("'" + k + "'" for k in TABLES)
    total = check_tables(
        metadata(
            db,
            "SELECT table_schema,table_name,engine FROM information_schema.tables "
            "WHERE table_type='BASE TABLE' AND table_schema IN (" + names + ")",
        )
    )
    require(
        metadata(db, "SELECT version FROM deuterium_pve.mmo_item_schema") == "2",
        "old_schema",
    )
    return total


def check_objects(db):
    # A SELECT-only account cannot see every trigger or event directly.
    if db.get("tablesOnly") is True:
        sql = "SELECT scheduled,routines,triggers_count FROM d9backup_meta.object_counts"
        require(metadata(db, sql).split() == ["0", "0", "0"], "extra_database_objects")


def dump(c, out):
    from evidence import MARK, presence_sql

    discover(c)
    db = c["database"]
    total = inspect(db)
    version = subprocess.check_output(
        [db["dump"], "--no-defaults", "--version"], timeout=10
    )
    require(b"8.0.45" in version and b"MySQL" in version, "dump_version")
    cmd = [
        db["dump"],
        *mysql_args(db),
        "--single-transaction",
        "--quick",
        "--skip-lock-tables",
        "--no-tablespaces",
        *(["--skip-events", "--skip-triggers", "--skip-routines"]
          if db.get("tablesOnly") is True else ["--routines", "--events", "--triggers"]),
        "--hex-blob",
        "--set-gtid-purged=OFF",
        "--databases",
        *TABLES,
    ]

    def probe():
        check_objects(db)
        flags = metadata(db, presence_sql("mysql"))
        require(re.fullmatch("[01]+", flags), "source_probe")
        out.write(MARK + flags.encode("ascii") + b"\n")

    probe()
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as p:
        try:
            while chunk := p.stdout.read(256 * 1024):
                out.write(chunk)
            require(p.wait() == 0 and inspect(db) == total, "dump_incomplete")
            probe()
        finally:
            if p.poll() is None:
                p.kill()


def world(node):
    props = within(node, "server.properties").read_text(encoding="utf-8-sig")
    names = re.findall(r"(?m)^\s*level-name\s*=\s*([^\r\n]+)", props)
    require(len(names) == 1 and re.fullmatch(r"[\w .-]+", names[0]), "world_name")
    path = within(node, names[0].strip())
    require((path / "level.dat").is_file(), "world_missing")
    return path


def login(c, out):
    source = world(Path(c["nodes"]["login"])) / "deuteriumpvp"
    with (
        tempfile.TemporaryDirectory(prefix="login-") as tmp,
        tarfile.open(fileobj=out, mode="w|") as tar,
    ):
        for name in SQLITE:
            src = sqlite3.connect(within(source, name).as_uri() + "?mode=ro", uri=True)
            path = Path(tmp) / name
            target = sqlite3.connect(path)
            try:
                src.backup(target)
                require(
                    target.execute("pragma integrity_check").fetchall() == [("ok",)],
                    "sqlite_integrity",
                )
            finally:
                target.close()
                src.close()
            tar.add(path, arcname=name)


def main():
    c = json.loads((HERE / "game.json").read_text(encoding="utf-8-sig"))
    name = os.environ.get("SSH_ORIGINAL_COMMAND", "")
    if name in (
        "preflight",
        "arm",
        "manual-check",
        "final-check",
        "cancel",
        "pause-daily",
        "pause",
        "resume",
        "stopped",
    ):
        from window import Panel, pause, resume, stopped

        panel = Panel(c)
        import time

        import calendar6
        from window import preflight

        if name == "cancel":
            calendar6.cancel(panel)
        elif name in ("preflight", "arm", "manual-check", "final-check"):
            if name in ("manual-check", "final-check"):
                discover(c)
            inspect(c["database"])
            running = preflight(c, panel, manual=name == "manual-check")
            if name == "arm":
                calendar6.arm(running, time.time())
            if name == "final-check":
                require(calendar6.confirmed(time.time()), "notice_missing")
        elif name == "pause-daily":
            pause(panel, c, daily=True)
        elif name == "pause":
            pause(panel, c)
        elif name == "resume":
            resume(panel)
        else:
            stopped(panel)
        return
    with gzip.GzipFile(
        fileobj=sys.stdout.buffer, mode="wb", compresslevel=1, mtime=0
    ) as out:
        if name == "mysql":
            dump(c, out)
        elif name == "sqlite":
            login(c, out)
        elif name in (*NODES, "players", "resources"):
            from assets import emit
            from window import Panel, stopped

            panel = Panel(c)
            stopped(panel)
            emit(c, name, out)
            stopped(panel)
        else:
            raise ValueError("unsupported")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        msg = (
            str(exc)
            if type(exc) is ValueError and re.fullmatch("[a-z_]{3,60}", str(exc))
            else type(exc).__name__
        )
        print("incomplete " + msg, file=sys.stderr)
        sys.exit(1)

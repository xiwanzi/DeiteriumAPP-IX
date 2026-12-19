"""Content evidence from the actual dump stream, checked against an isolated re-export."""

import hashlib
import re
import subprocess
import tempfile
from pathlib import Path

CRITICAL = {
    "mysql": {
        "minecraft": "player_data backpack_data dc_sync_save_receipts xconomy xconomy_dc_ledger d9_team_inventory_receipts d9_team_warehouses d9_team_state d9_team_payments d9_team_payouts fxeasy_ledger_v3 fxeasy_market_tape_v3 fxeasy_tx_receipts",
        "deuterium_core_v2_test": "dc_items dc_commands dc_players",
        "deuterium_mail_v2_test": "mails attachments mail_deliveries mail_claim_operation_bindings mail_delivery_items",
        "deuterium_pve": "mmo_item_schema mmo_item_instances mmo_weapons mmo_weapon_training mmo_item_holds mmo_item_stock_moves mmo_item_deliveries mmo_item_work mmo_item_jobs mmo_shop_orders pve_progress",
    },
    "mariadb": {
        "deuterium_backend": "identities supply_orders supply_deliveries core_mail_receipts commerce_resources_v2 player_inventory_snapshots"
    },
}
MARK = b"-- D9 presence "


def require(value, code):
    if not value:
        raise ValueError(code)


def presence_sql(kind):
    return (
        "SELECT CONCAT("
        + ",".join(
            "EXISTS(SELECT 1 FROM " + db + "." + table + " LIMIT 1)"
            for db, names in CRITICAL[kind].items()
            for table in names.split()
        )
        + ")"
    )


def rows(text):
    # mysqldump --hex-blob extended INSERT. Never split commas inside SQL strings.
    start = 0
    quoted = False
    skip = -1
    for m in re.finditer(rb"['\\()]|,", text):
        i = m.start()
        if i <= skip:
            continue
        char = text[i]
        if quoted and char == 92:
            skip = i + 1
            continue
        if char == 39:
            quoted = not quoted
            continue
        if not quoted and char == 41 and text[i + 1 : i + 2] in (b",", b";"):
            require(text[start : start + 1] == b"(", "invalid_row")
            yield text[start : i + 1]
            start = i + 2
    require(
        not quoted and text.endswith(b");") and start == len(text), "unreadable_insert"
    )


def extract(path, kind):
    required = [db + "." + t for db, ts in CRITICAL[kind].items() for t in ts.split()]
    digests = {k: [] for k in required}
    tables = set()
    db = ""
    checkpoints = []
    with Path(path).open("rb") as fp:
        while line := fp.readline(64 * 1024**2):
            require(line.endswith(b"\n"), "oversized_or_truncated_statement")
            if line.startswith(MARK):
                checkpoints.append(line[len(MARK) :].strip().decode("ascii"))
            if line.startswith(b"USE "):
                db = line.split(b"\x60")[1].decode("ascii")
            elif line.startswith((b"CREATE TABLE ", b"INSERT INTO ")):
                name = db + "." + line.split(b"\x60")[1].decode("utf8")
                if line.startswith(b"CREATE TABLE "):
                    require(name not in tables, "duplicate_table")
                    tables.add(name)
                elif name in digests:
                    values = line.partition(b" VALUES ")[2].rstrip()
                    digests[name].extend(
                        hashlib.sha256(row).digest() for row in rows(values)
                    )
    require(tables.issuperset(required), "required_table_missing")
    fields = {
        k: dict(count=len(v), sha256=hashlib.sha256(b"".join(sorted(v))).hexdigest())
        for k, v in digests.items()
    }
    seen = "".join("1" if fields[k]["count"] else "0" for k in required)
    if checkpoints:
        require(checkpoints == [seen, seen], "source_presence_requires_review")
    return {
        "tables": sorted(tables),
        "fields": fields,
        "presenceChecked": bool(checkpoints),
    }


def compare(source, replay):
    require(source["tables"] == replay["tables"], "table_set_changed")
    for key, value in source["fields"].items():
        require(
            replay["fields"].get(key) == value, "rows_changed_" + key.split(".")[-1]
        )


def check_import(dump, kind, home, cli, tmp):
    source = extract(dump, kind)
    tool = "mysqldump.exe" if kind == "mysql" else "mariadb-dump.exe"
    flags = [
        x
        for x in cli[1:]
        if x.startswith(
            (
                "--defaults-file=",
                "--no-defaults",
                "--user=",
                "--protocol=",
                "--shared-memory-base-name=",
                "--socket=",
                "--host=",
            )
        )
    ]
    with tempfile.TemporaryDirectory(dir=tmp) as scratch:
        file = Path(scratch) / "verify.sql"
        with file.open("xb") as out:
            rc = subprocess.run(
                [
                    str(home / "bin" / tool),
                    *flags,
                    "--quick",
                    "--single-transaction",
                    "--hex-blob",
                    "--no-tablespaces",
                    "--skip-lock-tables",
                    "--databases",
                    *CRITICAL[kind],
                ],
                stdout=out,
                stderr=subprocess.DEVNULL,
                timeout=300,
            )
        require(rc.returncode == 0, "reexport_failed")
        compare(source, extract(file, kind))
    return source

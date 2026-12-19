"""Isolated replay only. No arbitrary host or database connection parameters."""

import argparse
import contextlib
import json
import os
import pathlib
import re
import shutil
import subprocess
import tempfile
import time
import uuid

from vault import atomic, need, now, sha, verify

if not __debug__ or os.name != "nt":
    raise RuntimeError("Windows, unoptimized Python required")
P = pathlib.Path


def run(cmd, stdin=b"", limit=100):
    r = subprocess.run(
        cmd, input=stdin, capture_output=True, timeout=limit, creationflags=0x08000000
    )
    if r.returncode:
        raise RuntimeError(
            "isolated tool status "
            + str(r.returncode)
            + " "
            + str(re.findall(rb"ERROR \d+|MY-\d+", r.stderr)[:3])
        )
    return r.stdout


@contextlib.contextmanager
def scratch():
    parent = (P(os.environ["LOCALAPPDATA"]) / "Temp").resolve(strict=True)
    d = P(tempfile.mkdtemp(dir=parent, prefix="IX-stage3-proof-")).resolve(strict=True)
    assert d.parent == parent and d.name.startswith("IX-stage3-proof-")
    try:
        yield d
    finally:
        if (
            d.resolve() == d
            and d.parent == parent
            and not d.is_junction()
            and not d.is_symlink()
        ):
            shutil.rmtree(d)
        print("lab removed", not d.exists())


@contextlib.contextmanager
def mysqllab(d):
    sm = "IXTEST" + uuid.uuid4().hex
    # MySQL 8.0 still reads the user's login path with --no-defaults.
    # --no-login-paths is an 8.4 option. Use an absent per-lab login path on both.
    os.environ["MYSQL_TEST_LOGIN_FILE"] = str(d / (sm + ".absent"))
    data = d / "db"
    data.mkdir()
    opts = [
        str(base / "bin/mysqld.exe"),
        "--no-defaults",
        "--console",
        "--basedir=" + str(base),
        "--datadir=" + str(data),
        "--tmpdir=" + str(d),
        "--log-error=" + str(d / "lab.err"),
        "--skip-networking",
        "--skip-replica-start",
        "--mysqlx=OFF",
        "--shared-memory",
        "--shared-memory-base-name=" + sm,
        "--secure-file-priv=NULL",
        "--local-infile=OFF",
        "--skip-log-bin",
        "--event-scheduler=DISABLED",
        "--innodb-buffer-pool-size=128M",
        "--innodb-flush-log-at-trx-commit=2",
        "--innodb-redo-log-capacity=64M",
    ]
    cli = [
        str(base / "bin/mysql.exe"),
        "--no-defaults",
        "--protocol=MEMORY",
        "--shared-memory-base-name=" + sm,
        "--user=root",
        "--batch",
        "--binary-mode",
        "--default-character-set=utf8mb4",
        "--skip-column-names",
        "--skip-reconnect",
    ]

    def q(query):
        return run(cli, query.encode() + b";\n").decode().strip()

    run(opts + ["--initialize-insecure"])
    p = subprocess.Popen(
        opts,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=0x08000000,
    )
    verified = False
    try:
        for i in range(100):
            if p.poll() is not None:
                raise RuntimeError("lab failed start")
            try:
                r = q(
                    "SELECT @@datadir,@@skip_networking,@@local_infile,@@event_scheduler,@@log_bin,@@port,@@version"
                )
                break
            except RuntimeError:
                time.sleep(0.15)
        else:
            raise RuntimeError("lab wait")
        vals = r.split("\t")
        print("isolated MySQL", vals[1:])
        assert (
            P(vals[0]).resolve() == data
            and vals[1:5] == ["1", "0", "DISABLED", "0"]
            and vals[5] == "0"
        )
        verified = True
        yield q, cli
    finally:
        if p.poll() is None and verified:
            try:
                q("SHUTDOWN")
                p.wait(25)
            except Exception:
                pass
        if p.poll() is None:
            p.terminate()
            p.wait(12)


@contextlib.contextmanager
def maria(d):
    data = d / "maria"
    sm = "D9TEST" + uuid.uuid4().hex
    run(
        [
            str(home / "bin/mariadb-install-db.exe"),
            "--skip-networking",
            "--datadir=" + str(data),
        ]
    )
    init = d / "first.sql"
    cred = d / "client.cnf"
    tmp_pw = uuid.uuid4().hex
    init.write_text("ALTER USER 'root'@'localhost' IDENTIFIED BY '" + tmp_pw + "';\n")
    cred.write_text("[client]\npassword=" + tmp_pw + "\n")
    opts = [
        str(home / "bin/mariadbd.exe"),
        "--no-defaults",
        "--init-file=" + str(init),
        "--basedir=" + str(home),
        "--datadir=" + str(data),
        "--tmpdir=" + str(d),
        "--log-error=" + str(d / "maria.err"),
        "--skip-networking",
        "--skip-slave-start",
        "--enable-named-pipe",
        "--socket=" + sm,
        "--secure-file-priv=" + str(d),
        "--local-infile=0",
        "--skip-log-bin",
        "--event-scheduler=DISABLED",
        "--innodb-buffer-pool-size=128M",
        "--innodb-flush-log-at-trx-commit=2",
        "--max-allowed-packet=128M",
    ]
    cli = [
        str(home / "bin/mariadb.exe"),
        "--defaults-file=" + str(cred),
        "--protocol=PIPE",
        "--host=.",
        "--socket=" + sm,
        "--user=root",
        "--batch",
        "--binary-mode",
        "--default-character-set=utf8mb4",
        "--skip-column-names",
        "--skip-reconnect",
        "--max-allowed-packet=128M",
    ]

    def q(query):
        return run(cli, query.encode() + b";\n").decode().strip()

    p = subprocess.Popen(
        opts,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=0x08000000,
    )
    verified = False
    try:
        for i in range(100):
            if p.poll() is not None:
                pass
                raise RuntimeError("lab failed start")
            try:
                r = q(
                    "SELECT @@datadir,@@skip_networking,@@local_infile,@@event_scheduler,@@log_bin,@@port,@@version"
                )
                break
            except RuntimeError:
                time.sleep(0.15)
        else:
            raise RuntimeError("lab wait")
        vals = r.split("\t")
        print("isolated MariaDB", vals[1:])
        assert (
            P(vals[0]).resolve() == data
            and vals[1:5] == ["1", "0", "DISABLED", "0"]
            and vals[5] == "0"
        )
        verified = True
        yield q, cli
    finally:
        if p.poll() is None and verified:
            try:
                q("SHUTDOWN")
                p.wait(25)
            except Exception:
                pass
        if p.poll() is None:
            p.terminate()
            p.wait(12)


def importsql(cli, file):
    begin = time.monotonic()
    with file.open("rb") as fp:
        ret = subprocess.run(
            cli, stdin=fp, capture_output=True, timeout=300, creationflags=0x08000000
        )
    print(
        "import",
        file.name,
        "seconds",
        round(time.monotonic() - begin, 3),
        "code",
        ret.returncode,
        re.findall(rb"ERROR \d+|at line \d+", ret.stderr)[:4],
    )
    assert ret.returncode == 0


def mysql_check(q, source=None):
    checks = q("""SELECT COUNT(*) FROM information_schema.tables WHERE table_schema IN
 ('minecraft','deuterium_core_v2_test','deuterium_mail_v2_test','deuterium_pve');
 SELECT version FROM deuterium_pve.mmo_item_schema;
 SELECT COUNT(*) FROM deuterium_pve.mmo_item_instances;
 SELECT COUNT(*) FROM deuterium_pve.mmo_weapons;
 SELECT COUNT(*) FROM deuterium_pve.mmo_item_deliveries WHERE state='REVIEW';
 SELECT COUNT(*) FROM deuterium_pve.mmo_item_work;
 SELECT COUNT(*) FROM deuterium_pve.mmo_item_instances i LEFT JOIN deuterium_pve.mmo_weapons w
 ON i.item_id=w.weapon_id AND i.cluster_id=w.cluster_id
 WHERE JSON_UNQUOTE(JSON_EXTRACT(i.document,'$.kind'))='mmo:gun' AND w.weapon_id IS NULL;
 SELECT COUNT(*) FROM minecraft.player_data;""")
    n = list(map(int, checks.split()))
    need(n[1] == 2 and n[6] == 0, "item_link_or_schema")
    if source is None:
        need(n[2] > 0 and n[3] > 0 and n[7] > 0, "missing_source_evidence")
    else:
        for index, table in (
            (2, "deuterium_pve.mmo_item_instances"),
            (3, "deuterium_pve.mmo_weapons"),
            (7, "minecraft.player_data"),
        ):
            need(
                source["fields"][table]["count"] == n[index], "business_count_mismatch"
            )
    repaired = check_player(q) if n[7] else 0
    return dict(
        tables=n[0],
        schema=n[1],
        items=n[2],
        weapons=n[3],
        review=n[4],
        pending=n[5],
        players=n[7],
        repairedRows=repaired,
    )


def check_player(q):
    # Deliberately damage just this temporary instance. Compare all player rows and balances before/after.
    before = q(
        "CHECKSUM TABLE minecraft.player_data,minecraft.backpack_data,minecraft.xconomy,deuterium_pve.mmo_item_instances"
    )
    outcome = q("""USE minecraft;
 CREATE TEMPORARY TABLE lost LIKE player_data;
 INSERT INTO lost SELECT * FROM player_data WHERE player_nbt IS NOT NULL ORDER BY uuid LIMIT 1;
 SELECT COUNT(*) FROM lost;
 DELETE p FROM player_data p INNER JOIN lost r ON p.uuid=r.uuid;
 SELECT ROW_COUNT();
 INSERT INTO player_data SELECT * FROM lost;
 SELECT ROW_COUNT();
 SELECT COUNT(*) FROM player_data p JOIN lost r ON r.uuid=p.uuid
 WHERE p.player_nbt<=>r.player_nbt AND p.cap_nbt<=>r.cap_nbt AND p.achievements<=>r.achievements;""")
    after = q(
        "CHECKSUM TABLE minecraft.player_data,minecraft.backpack_data,minecraft.xconomy,deuterium_pve.mmo_item_instances"
    )
    need(
        outcome.split() == ["1"] * 4 and before == after and "NULL" not in after,
        "player_restore_failed",
    )
    return 1


def maria_check(q):
    vals = q("""USE deuterium_backend;
 SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=database();
 SELECT COUNT(*) FROM supply_orders;
 SELECT COALESCE(SUM(quantity),0) FROM supply_orders;
 SELECT COUNT(*) FROM supply_deliveries;
 SELECT COUNT(*) FROM supply_deliveries WHERE state IN ('MAIL','INVENTORY') AND (receipt_json IS NULL OR LENGTH(receipt_json)=0);
 SELECT COUNT(*) FROM (SELECT order_id,ordinal FROM supply_deliveries GROUP BY order_id,ordinal HAVING COUNT(*)>1) bad;
 SELECT COUNT(*) FROM supply_orders o LEFT JOIN (SELECT order_id,COUNT(*) n FROM supply_deliveries GROUP BY order_id) d
 ON d.order_id=o.id WHERE o.quantity<>COALESCE(d.n,0);
 SELECT COUNT(*) FROM core_mail_receipts""")
    n = list(map(int, vals.split()))
    need(n[2] == n[3] and n[4:7] == [0, 0, 0], "receipt_mismatch")
    return dict(tables=n[0], orders=n[1], deliveries=n[2], mailReceipts=n[7])


def drill(folder):
    from evidence import check_import

    started = time.monotonic()
    m = verify(folder)
    need(
        m["complete"] and set(m["sources"]) >= {"mysql", "mariadb", "sqlite"},
        "not_database_backup",
    )
    result = {
        "kind": "database",
        "batch": m["batch"],
        "manifest": sha(folder / "manifest.json"),
    }
    with scratch() as d:
        with mysqllab(d) as (q, cli):
            importsql(cli, folder / "mysql/game.sql")
            expected = check_import(folder / "mysql/game.sql", "mysql", base, cli, d)
            result["mysql"] = mysql_check(q, expected)
            result["mysql"]["evidence"] = expected
    with scratch() as d:
        with maria(d) as (q, cli):
            importsql(cli, folder / "mariadb/business.sql")
            result["mariadb"] = maria_check(q)
            result["mariadb"]["evidence"] = check_import(
                folder / "mariadb/business.sql", "mariadb", home, cli, d
            )
    verified = all(
        result[k]["evidence"]["presenceChecked"] for k in ("mysql", "mariadb")
    )
    for key in ("mysql", "mariadb"):
        original = m["sources"][key].get("evidence")
        if original:
            need(original == result[key]["evidence"], "evidence_mismatch")
        else:
            verified = False
    result.update(
        passed=verified,
        stage="verified" if verified else "imported",
        verified=now() if verified else None,
        seconds=round(time.monotonic() - started, 2),
    )
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=P)
    parser.add_argument("--mysql-home", type=P, required=True)
    parser.add_argument("--maria-home", type=P, required=True)
    parser.add_argument("--receipt", type=P, required=True)
    args = parser.parse_args()
    base = args.mysql_home.resolve(strict=True)
    home = args.maria_home.resolve(strict=True)
    need(
        not args.receipt.exists()
        and not args.receipt.resolve().is_relative_to(args.folder.resolve()),
        "use_new_receipt",
    )
    report = drill(args.folder.resolve(strict=True))
    atomic(args.receipt, report)
    print(json.dumps(report))

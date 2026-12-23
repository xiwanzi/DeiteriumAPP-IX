"""Restore data only, using the installed schema and a local DML-only login."""

import gzip
import shutil
import threading
import hashlib
import re
import subprocess
from pathlib import Path

from vault import need, SCHEMAS

# Do not feed a SQL file to an administrative client. Accept exactly the literal
# tuples emitted by our --hex-blob dumps. Never relay DDL, client commands or SET.
IDENT = rb"[a-zA-Z0-9_]+"
USE = re.compile(rb"USE \x60(" + IDENT + rb")\x60;")
CREATE = re.compile(rb"CREATE TABLE \x60(" + IDENT + rb")\x60 \(")
INSERT = re.compile(rb"INSERT INTO \x60(" + IDENT + rb")\x60 VALUES ")
VALUE = re.compile(
    rb"(?:NULL|0x[0-9A-Fa-f]+|-?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?|'(?:[^'\\]|\\.|'')*')"
)
LIMIT = 64 * 1024**2


def tuples(data):
    i = 0
    while data[i : i + 1] == b"(":
        start = i
        while True:
            m = VALUE.match(data, i + 1)
            need(m, "unsupported_value")
            i = m.end()
            if data[i : i + 1] != b",":
                break
        need(data[i : i + 1] == b")", "unsupported_tuple")
        i += 1
        yield data[start:i]
        if i + 1 == len(data) and data[i] == 59:
            return
        need(data[i : i + 1] == b",", "unsupported_insert")
        i += 1
    raise ValueError("unsupported_insert")


def ddl_line(line):
    # MySQL 8.0 can make the implicit character set explicit on re-export.
    # Only the redundant charset immediately before its own collation is cosmetic.
    # Retain the complete COLLATE name, type, nullability, default and constraints.
    if line.startswith(b") ENGINE="):
        return re.sub(rb"^([)] ENGINE=InnoDB) AUTO_INCREMENT=[0-9]+(?= )", rb"\1", line)
    return re.sub(
        rb"^( +\x60[A-Za-z0-9_]+\x60 (?:var)?char\([0-9]+\)|"
        rb" +\x60[A-Za-z0-9_]+\x60 (?:tiny|medium|long)?text)"
        rb" CHARACTER SET ([a-zA-Z0-9]+)(?= COLLATE \2_[a-zA-Z0-9_]+(?: |,|$))",
        rb"\1",
        line,
    )


def scan(path, kind, emit=None):
    allowed = set(SCHEMAS if kind == "mysql" else ["deuterium_backend"])
    schema, rows = {}, {}
    db, creating = "", ""
    definition = None
    end = False
    with gzip.open(path, "rb") if Path(path).suffix == ".gz" else Path(path).open("rb") as src:
        while raw := src.readline(LIMIT):
            need(raw.endswith(b"\n"), "sql_size")
            line = raw.rstrip(b"\r\n")
            if creating:
                definition.update(ddl_line(line) + b"\n")
                if line.startswith(b") ENGINE="):
                    need(b"ENGINE=InnoDB" in line, "wrong_engine")
                    schema[creating] = definition.hexdigest()
                    creating = ""
                continue
            if line.startswith(b"USE "):
                m = USE.fullmatch(line)
                need(m and m[1].decode() in allowed, "wrong_schema")
                db = m[1].decode()
            elif line.startswith(b"CREATE TABLE "):
                m = CREATE.fullmatch(line)
                need(m and db, "unsupported_table")
                creating = db + "." + m[1].decode()
                need(creating not in rows, "duplicate_table")
                definition = hashlib.sha256(line)
                rows[creating] = []
            elif line.startswith(b"INSERT INTO "):
                m = INSERT.match(line)
                need(m and db, "unsupported_insert")
                table = db + "." + m[1].decode()
                need(table in schema, "undeclared_table")
                values = line[m.end() :]
                for row in tuples(values):
                    rows[table].append(hashlib.sha256(row).digest())
                if emit:
                    emit(table, values)
            elif line.startswith(b"-- Dump completed on "):
                end = True
            else:
                need(
                    not line
                    or line.startswith(
                        (
                            b"--",
                            b"/*",
                            b"DROP TABLE ",
                            b"CREATE DATABASE ",
                            b"LOCK TABLES ",
                            b"UNLOCK TABLES;",
                            b"SET ",
                            b"DELIMITER ",
                        )
                    ),
                    "unsupported_dump",
                )
    need(not creating and end and {t.split(".")[0] for t in schema} == allowed, "sql_incomplete")
    return schema, {k: hashlib.sha256(b"".join(sorted(v))).digest() for k, v in rows.items()}


def quote(name):
    need(re.fullmatch(r"[a-zA-Z0-9_]+\.[a-zA-Z0-9_]+", name), "bad_table")
    return b"\x60" + name.encode().replace(b".", b"\x60.\x60") + b"\x60"


def transaction(source, before, kind, targets, out):
    live, _ = scan(before, kind)
    selected = set(live) if kind == "mysql" else {"deuterium_backend." + t for t in targets}
    need(selected and selected <= live.keys(), "unknown_business_table")
    if kind == "mariadb":
        for name in targets:
            need(
                not name.lower().startswith(
                    (
                        "identit",
                        "auth",
                        "admin",
                        "backup",
                        "player_recovery",
                        "schema_",
                        "login",
                        "session",
                        "password",
                        "permission",
                    )
                ),
                "protected_table",
            )
    # Build and validate the entire input before the first write. No DDL, TRUNCATE,
    # auto-reconnect, automatic retries or replay of grants and account sessions.
    out.write(
        b"SET SESSION sql_mode='STRICT_ALL_TABLES,NO_AUTO_VALUE_ON_ZERO';\n"
        b"SET time_zone='+00:00';\nSET FOREIGN_KEY_CHECKS=0;\nSTART TRANSACTION;\n"
    )
    for table in sorted(selected):
        out.write(b"DELETE FROM " + quote(table) + b";\n")

    def emit(table, values):
        if table in selected:
            out.write(b"INSERT INTO " + quote(table) + b" VALUES " + values + b"\n")

    old, rows = scan(source, kind, emit)
    need(live == old, "schema_changed")
    out.write(b"COMMIT;\n")
    return {k: rows[k] for k in selected}


class Data:
    def __init__(self, kind, config):
        self.kind = kind
        self.targets = config.get("businessTables", [])
        self.schemas = list(SCHEMAS) if kind == "mysql" else ["deuterium_backend"]
        flags = [
            "--defaults-file=" + config["defaultsFile"],
            "--protocol=TCP",
            "--host=127.0.0.1",
            "--port=" + str(int(config["port"])),
        ]
        self.client = [
            config["client"],
            *flags,
            "--batch",
            "--skip-column-names",
            "--binary-mode",
            "--skip-reconnect",
            "--local-infile=0",
            "--default-character-set=utf8mb4",
        ]
        self.dump = [
            config["dump"],
            *flags,
            "--single-transaction",
            "--quick",
            "--skip-lock-tables",
            "--hex-blob",
            "--no-tablespaces",
            "--skip-triggers",
            *(["--set-gtid-purged=OFF"] if kind == "mysql" else []),
            "--databases",
            *self.schemas,
        ]
        self.identity = config["identity"]

    def check(self):
        field = "@@server_uuid" if self.kind == "mysql" else "CONCAT(@@hostname,':',@@server_id)"
        query = "SELECT CONCAT(" + field + ",'/',@@port,'/',@@version);"
        result = subprocess.run(self.client, input=query.encode(), capture_output=True, timeout=30)
        need(
            result.returncode == 0 and result.stdout.decode().strip() == self.identity,
            "wrong_instance",
        )

    def export(self, file):
        self.check()
        if file.suffix == ".gz":
            with gzip.open(file, "xb", compresslevel=1) as out:
                pipe(self.dump, out, True)
        else:
            with file.open("xb") as out:
                rc = subprocess.run(self.dump, stdout=out, stderr=subprocess.DEVNULL, timeout=360)
                need(rc.returncode == 0, "safety_dump_failed")
        return scan(file, self.kind)

    def prepare(self, source, before, work):
        self.check()
        with gzip.open(work / "transaction.sql.gz", "xb", compresslevel=1) as stream:
            expected = transaction(source, before, self.kind, self.targets, stream)
        return {name: value.hex() for name, value in expected.items()}

    def apply(self, source, before, work, prepared=None):
        expected = prepared or self.prepare(source, before, work)
        self.check()
        with gzip.open(work / "transaction.sql.gz", "rb") as stream:
            pipe(self.client, stream, False)
        _, actual = self.export(work / "verified.sql.gz")
        need(
            all(
                name in actual and actual[name].hex() == digest for name, digest in expected.items()
            ),
            "data_mismatch",
        )
        return len(expected)


def pipe(cmd, stream, exporting):
    # Stream the protection and verification dumps on small system disks.
    with subprocess.Popen(
        cmd,
        stdin=subprocess.DEVNULL if exporting else subprocess.PIPE,
        stdout=subprocess.PIPE if exporting else subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    ) as proc:
        timer = threading.Timer(600, proc.kill)
        timer.start()
        try:
            if exporting:
                shutil.copyfileobj(proc.stdout, stream, 1024**2)
            else:
                with proc.stdin:
                    shutil.copyfileobj(stream, proc.stdin, 1024**2)
            need(proc.wait() == 0, "safety_dump_failed" if exporting else "transaction_failed")
        finally:
            timer.cancel()
            if proc.poll() is None:
                proc.kill()

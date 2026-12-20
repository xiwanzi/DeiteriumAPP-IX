import os
import unittest
from pathlib import Path

import drill
from recovery_sql import ddl_line, Data, SCHEMAS, tuples, scan


class RestoreSQL(unittest.TestCase):
    def test_mysql_reexport_only_ignores_proven_redundant_charset(self):
        for kind in (b"varchar(48)", b"char(36)", b"mediumtext", b"text"):
            column = b"  " + bytes([96]) + b"payload" + bytes([96]) + b" " + kind
            suffix = b" COLLATE utf8mb4_bin NOT NULL,"
            plain = column + suffix
            expanded = column + b" CHARACTER SET utf8mb4" + suffix
            self.assertEqual(ddl_line(expanded), plain)
            for edit in (
                expanded.replace(b"_bin", b"_general_ci"),
                expanded.replace(b"NOT NULL", b"NULL"),
                expanded.replace(b"SET utf8mb4", b"SET latin1"),
                expanded.replace(kind, b"binary(16)"),
            ):
                self.assertNotEqual(ddl_line(edit), plain)
        comment = b"  note varchar(100) DEFAULT ' CHARACTER SET utf8mb4 COLLATE utf8mb4_bin AUTO_INCREMENT=1 '"
        self.assertEqual(ddl_line(comment), comment)

    def test_literal_tuples(self):
        self.assertEqual(
            len(list(tuples(rb"(12,'x,y () \'q\'',0x0002,NULL),(0,1.0e-6,-1,'text');"))), 2
        )
        for value in (b"('text'); drop", b"(unknown());", b"(1);(1);", b"(1,);", b"('x);"):
            with self.assertRaises(ValueError):
                list(tuples(value))

    @unittest.skipUnless(os.environ.get("D9_RESTORE_LAB"), "needs local MySQL and MariaDB tools")
    def test_real_databases(self):
        base = Path(os.environ["D9_RESTORE_LAB"]).resolve()
        drill.base = base / "mysql8045"
        drill.home = base / "maria" / "mariadb-10.5.29-winx64"
        for mysql in (True, False):
            lab = drill.mysqllab if mysql else drill.maria
            kind = "mysql" if mysql else "mariadb"
            names = SCHEMAS if mysql else ["deuterium_backend"]
            with self.subTest(kind=kind), drill.scratch() as d, lab(d) as (q, cli):
                for db in names:
                    q(
                        f"CREATE DATABASE {db} CHARACTER SET utf8mb4; CREATE TABLE {db}.sample(id int primary key, note text, rawdata blob) ENGINE=InnoDB; "
                        f"INSERT INTO {db}.sample VALUES (1,'hello, () 世界',0x001A),(2,'quote''s',NULL)"
                    )
                q(f"CREATE TABLE {db}.identities(id int primary key) ENGINE=InnoDB")
                host = "@@server_uuid" if mysql else "CONCAT(@@hostname,':',@@server_id)"
                data = Data(
                    kind,
                    dict(
                        client=cli[0],
                        dump=str(
                            Path(cli[0]).with_name("mysqldump.exe" if mysql else "mariadb-dump.exe")
                        ),
                        port=0,
                        defaultsFile="unused",
                        identity=q("SELECT CONCAT(" + host + ",'/',@@port,'/',@@version)"),
                        businessTables=["sample"],
                    ),
                )
                data.client = cli
                data.dump[1:5] = [
                    f
                    for f in cli[1:]
                    if f.startswith(
                        (
                            "--no-defaults",
                            "--defaults-file",
                            "--protocol=",
                            "--shared-memory-base-name=",
                            "--user=",
                            "--host=",
                            "--socket=",
                        )
                    )
                ]
                source, before = d / "source.sql", d / "before.sql.gz"
                data.export(source)
                for schema in names:
                    q(f"DELETE FROM {schema}.sample")
                q(f"INSERT INTO {db}.identities VALUES (3)")
                data.export(before)
                data.apply(source, before, d)
                for schema in names:
                    self.assertEqual(q(f"SELECT COUNT(*) FROM {schema}.sample"), "2")
                if not mysql:
                    self.assertEqual(q(f"SELECT id FROM {db}.identities"), "3")
                undo = d / "undo"
                undo.mkdir()
                data.apply(before, before, undo)
                self.assertEqual(scan(before, kind), scan(undo / "verified.sql.gz", kind))
                print("confirmed restore + undo", kind, len(names))

import datetime as dt
import gzip
import io
import os
import subprocess
import tarfile
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import game
import runner
import vault
import window


class Panel:
    def __init__(self):
        self.states = dict(login=3, amiya=3, odyssey=3, mek=0)
        self.events = []

    def status(self):
        return self.states.copy()

    def send(self, n, verb):
        self.events.append((n, verb))
        if verb != "command":
            self.states[n] = 3 if verb == "open" else 0


class Cases(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)

    def test_busy_and_original_state(self):
        p = Panel()
        before = p.status()
        marker = self.path / "window.json"

        def busy(c, ns):
            vault.need(False, "players_online")

        with self.assertRaises(ValueError):
            window.pause(p, {}, marker, busy)
        self.assertEqual(p.events, [])
        window.pause(p, {}, marker, lambda *_: None)
        self.assertFalse(any(p.states.values()))
        window.resume(p, marker, expired=True)
        self.assertTrue(marker.exists())
        with patch("window.time.time", return_value=time.time() + 920):
            window.resume(p, marker, expired=True)
        self.assertFalse(any(p.states.values()))
        with patch("window.time.time", return_value=time.time() + 1201):
            window.resume(p, marker, expired=True)
        self.assertEqual(p.states, before)
        self.assertFalse(any(n == "mek" for n, _ in p.events))
        self.assertFalse(marker.exists())

    def test_rollback_stop_exception(self):
        p = Panel()
        before = p.status()
        send = p.send

        def fail(n, action):
            if n == "amiya" and action == "stop":
                raise RuntimeError()
            send(n, action)

        p.send = fail
        with self.assertRaises(RuntimeError):
            window.pause(p, {}, self.path / "marker", lambda *_: None)
        self.assertEqual(p.states, before)

    def test_hour_independent_of_empty_window(self):
        now = dt.datetime(2026, 12, 19, 3, 50)
        self.assertEqual(runner.due({}, now), ["database"])
        self.assertEqual(runner.due({"hour": "2026121903"}, now), [])
        self.assertEqual(runner.due({"enabled": False}, now), [])
        self.assertEqual(runner.due({}, now.replace(hour=12)), ["database"])

    def test_schemas(self):
        rows = [
            s + "\t" + t + "\tInnoDB" for s, v in game.TABLES.items() for t in v.split()
        ]
        self.assertEqual(game.check_tables("\n".join(rows)), len(rows))
        for bad in (
            rows[:-1],
            [r for r in rows if not r.startswith("deuterium_pve")],
            [r for r in rows if "mmo_item_holds" not in r],
            [rows[0].replace("InnoDB", "MyISAM")] + rows[1:],
        ):
            with self.assertRaises(ValueError):
                game.check_tables("\n".join(bad))

    def test_allow_in_use_test_suffix_reject_other_instance(self):
        p = self.path / "plugin.yml"
        src = dict(
            file=p.name,
            role="core",
            modePath="type",
            hostPath="host",
            portPath="port",
            schemaPath="name",
        )
        for host, name in (
            ("localhost", "deuterium_core_v2_test"),
            ("other", "deuterium_core_v2_test"),
            ("localhost", "deuterium_test_pve"),
        ):
            p.write_text("type: mysql\nhost: " + host + "\nport: 3306\nname: " + name)
            if host == "localhost" and name == game.ROLES["core"]:
                self.assertEqual(game.role_schema(self.path, src), name)
            else:
                with self.assertRaises(ValueError):
                    game.role_schema(self.path, src)

    def test_properties_escapes_and_drift(self):
        paths = []
        for name in game.NODES:
            node = self.path / name
            paths.append(node)
            (node / "config").mkdir(parents=True)
            (node / "config/deuterium-pve-node.properties").write_text(
                "cluster_id=deuterium_ix\nserver_id="
                + name
                + "\nauthority_server_id=odyssey\nmode="
                + ("authority" if name == "odyssey" else "entry")
                + "\njdbc_url=jdbc\\:mysql\\://localhost\\:3306/deuterium_\\\n  pv\\u0065\n",
                encoding="utf8",
            )
        subprocess.run(
            ["javac", "-d", self.path, game.HERE / "PveSource.java"], check=True
        )
        cmd = ["java", "-cp", self.path, "PveSource", *paths]
        self.assertEqual(subprocess.check_output(cmd), b"OK")
        for value in (
            "jdbc:mysql://other:3306/deuterium_pve",
            "jdbc:mysql://localhost:3306/unknown",
            "jdbc:mysql://localhost:3306/deuterium_pve?password=forbidden",
        ):
            with (paths[2] / "config/deuterium-pve-node.properties").open("a") as f:
                f.write("jdbc_url=" + value + "\n")
            proc = subprocess.run(cmd, capture_output=True)
            self.assertNotEqual(proc.returncode, 0)
            self.assertNotIn(b"forbidden", proc.stderr + proc.stdout)

    def test_tar_and_truncated_transport(self):
        for name in (
            "../outside",
            "D:/escape",
            "a\\..\\file",
            "folder:secret",
            "/absolute",
        ):
            stream = io.BytesIO()
            with tarfile.open(mode="w", fileobj=stream) as t:
                f = tarfile.TarInfo(name)
                f.size = 1
                t.addfile(f, io.BytesIO(b"x"))
            stream.seek(0)
            with self.assertRaises(ValueError):
                vault.unpack(stream, self.path, 1024)
        data = gzip.compress(b"partial dump")[:-4]
        with self.assertRaises(EOFError):
            vault.receive(io.BytesIO(data), self.path / "cut", "mysql", 1024)

    def test_actual_kopia_partial_and_retry(self):
        exe = os.environ.get("D9_TEST_KOPIA")
        if not exe:
            self.skipTest("D9_TEST_KOPIA not set")
        v = vault.Vault(self.path, exe, os.urandom(24).hex(), 1)
        v.init()

        def pull(k, dest, limit):
            if k == "odyssey":
                raise EOFError()
            dest.mkdir()
            if k in vault.GAME:
                (dest / "level").mkdir()
                (dest / "level" / "level.dat").write_bytes(b"fixture")
            else:
                (dest / "fixture").write_bytes(b"a")

        calls = []
        first = v.collect("world", "test_cut", pull, lambda: calls.append(1))
        self.assertFalse(first["complete"])
        self.assertEqual(first["failed"], {"odyssey": "EOFError"})
        recovered = v.restore(first["id"], self.path / "restore")
        self.assertIn("amiya", recovered["sources"])
        self.assertNotIn("odyssey", recovered["sources"])
        self.assertTrue(
            (runner.isolated(v, "test_cut", "amiya") / "level/level.dat").exists()
        )
        with self.assertRaises(ValueError):
            runner.isolated(v, "test_cut", "odyssey")
        self.assertEqual(v.collect("world", "test_cut", pull)["id"], first["id"])
        with self.assertRaises(ValueError):
            runner.isolated(v, "test_cut")
        self.assertEqual(calls, [1])
        with self.assertRaises(ValueError):
            v.restore(first["id"], self.path / "restore")
        (self.path / "restore/amiya/level/level.dat").write_bytes(b"damaged")
        with self.assertRaises(ValueError):
            vault.verify(self.path / "restore")

    def test_no_free_space_and_failed_window(self):
        with (
            patch("vault.shutil.disk_usage") as disk,
            patch.object(vault.Vault, "catalog", return_value=[]),
        ):
            disk.return_value.free = 0
            v = vault.Vault(self.path, game.HERE / "game.py", "test")
            release = []
            with self.assertRaisesRegex(ValueError, "low_space"):
                v.collect(
                    "full",
                    "disk_full",
                    lambda *_: self.fail("started export"),
                    lambda: release.append(1),
                )
            self.assertEqual(release, [1])

    def test_pin_does_not_break_import_proof(self):
        snap = dict(
            id="second",
            object="stable",
            scope="fixed",
            complete=True,
            batch="batch",
            at=vault.now(),
            pinned=True,
        )
        state = {"proofs": {"stable": {"passed": True, "kind": "database"}}}
        with patch.object(vault.Vault, "catalog", return_value=[snap]):
            v = vault.Vault(self.path, game.HERE / "game.py", "test")
            # Old import-only proofs must not be upgraded when installing the new reader.
            self.assertFalse(
                runner.status(v, state, dt.datetime.now(runner.UTC8))["proofs"]
            )
            state["proofs"]["stable"]["stage"] = "verified"
            result = runner.status(v, state, dt.datetime.now(runner.UTC8))
            self.assertEqual(len(result["proofs"]), 1)
            snap["object"] = "different"
            self.assertFalse(
                runner.status(v, state, dt.datetime.now(runner.UTC8))["proofs"]
            )

    def test_unverified_never_promoted(self):
        with patch.object(
            vault.Vault,
            "catalog",
            return_value=[
                dict(
                    batch="case",
                    id="gone",
                    scope="database",
                    complete=True,
                    at=vault.now(),
                    pinned=False,
                )
            ],
        ):
            v = vault.Vault(self.path, game.HERE / "game.py", "test")
            out = runner.status(
                v,
                {"proofs": {"expired": {"passed": True}}},
                dt.datetime.now(runner.UTC8),
            )
            self.assertFalse(out["proofs"])
            self.assertTrue(out["database"])


if __name__ == "__main__":
    unittest.main()

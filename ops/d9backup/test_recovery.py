import io
import json
import os
import sqlite3
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import recovery
import recovery_files
import recovery_host
import runner
import vault


class InProcess(recovery.Host):
    """Use the actual sender, tar protocol and receiver. Replace only SSH."""

    def send(self, message, stream):
        return recovery_host.execute(
            self.remote.hosts[self.role], message, stream, self.remote.factories[self.role]
        )

    def stage(self, stage, manifest):
        files, index = recovery.bundle(stage, manifest, self.base, self.role, self.remote.c)
        stream = io.BytesIO()
        recovery.send_stream(stream, dict(self.base, action="stage"), stage, files, index)
        stream.seek(0)
        result = self.send(json.loads(stream.readline()), stream)
        self.verify(json.dumps(result), "staged")

    def call(self, action, expected):
        result = self.send(dict(self.base, action=action), None)
        return self.verify(json.dumps(result), expected)


class LocalGame:
    def __init__(self, c, target, work):
        self.c = c
        self.work = work
        self.target = target
        self.active = work.parent / "restore-active.json"

    @property
    def panel(self):
        return Mock(status=lambda: {self.target: 3}, ready=lambda n: True)

    @property
    def nodes(self):
        return [self.target]

    def plan(self, index):
        recovery_files.prepare(self.c, self.target, self.work, index)

    def freeze(self):
        vault.atomic(self.active, {"id": self.work.name})

    def stopped(self):
        return True

    def start(self):
        if (self.work / "original" / "0").exists() and self.c.get("fail"):
            raise RuntimeError("boot_failed")

    def stop(self):
        pass

    def release(self):
        self.active.unlink()


class Recovery(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.game = self.root / "mek"
        self.world = self.game / "verifyworld"
        (self.world / "playerdata").mkdir(parents=True)
        (self.world / "level.dat").write_bytes(b"current")
        (self.world / "playerdata" / "test.dat").write_bytes(b"current player")
        (self.game / "server.properties").write_text("level-name=verifyworld\n")
        self.host = dict(
            nodes={"mek": str(self.game)},
            root=str(self.root),
            role="game",
            targets=["mek"],
            reserveGiB=1,
        )
        self.req = dict(
            id="job_" + "3" * 32,
            batch="real_daily",
            action="restore",
            part="mek",
            expires=time.time() + 120,
            operator="qa",
            reason="test",
            requestedAt=vault.now(),
        )

    def test_game_files_loss_between_renames(self):
        work = self.root / "stage"
        new = work / "input" / "mek" / "verifyworld"
        new.mkdir(parents=True)
        (new / "level.dat").write_bytes(b"candidate")
        recovery_files.prepare(self.host, "mek", work)
        (work / "original").mkdir()
        self.world.rename(work / "original" / "0")
        for _ in range(2):
            recovery_files.revert(work)
            self.assertEqual((self.world / "level.dat").read_bytes(), b"current")

    def test_login_restores_only_matching_pair(self):
        self.host["nodes"]["login"] = str(self.game)
        work = self.root / "stage"
        new = work / "input" / "login" / "verifyworld"
        db = new / "deuteriumpvp"
        db.mkdir(parents=True)
        (new / "level.dat").write_bytes(b"candidate")
        sql = work / "input" / "sqlite"
        sql.mkdir()
        with self.assertRaises(ValueError):
            recovery_files.prepare(self.host, "login", work)
        for name in vault.SQLITE:
            (db / (name + "-wal")).write_bytes(b"stale")
            (db / name).write_bytes(b"never replay")
            c = sqlite3.connect(sql / name)
            c.execute("CREATE TABLE fixture(n INT)")
            c.close()
        recovery_files.prepare(self.host, "login", work)
        recovery_files.switch(work, True)
        target = self.world / "deuteriumpvp"
        self.assertEqual({p.name for p in target.iterdir()}, vault.SQLITE)
        for name in vault.SQLITE:
            self.assertEqual(vault.sha(target / name), vault.sha(sql / name))

    def test_only_cmi_database_rotation_ignored_by_version_guard(self):
        mod = self.root / "test.jar"
        mod.write_bytes(b"stable")
        copy = self.root / "db.zip"
        copy.write_bytes(b"new")
        base = "login/plugins/CMI/DatabaseBackups/"
        prior = {
            "login/mods/test.jar": vault.sha(mod),
            base + "2026-12-10_03-41-36_cmi.sqlite.db.zip": "old",
        }
        live = [
            (mod, "login/mods/test.jar"),
            (copy, base + "2026-12-20_07-14-08_cmi.sqlite.db.zip"),
        ]
        with patch("assets.selection", return_value=live):
            recovery_files.check_version({}, prior)
            live.append((copy, "login/tacz/weapons.zip"))
            with self.assertRaisesRegex(ValueError, "version_mismatch"):
                recovery_files.check_version({}, prior)
            live.pop()
            mod.write_bytes(b"other")
            with self.assertRaisesRegex(ValueError, "version_mismatch"):
                recovery_files.check_version({}, prior)

    def test_wrong_world_and_stale_revision(self):
        new = self.root / "input" / "mek" / "wrong"
        new.mkdir(parents=True)
        with self.assertRaisesRegex(ValueError, "world_set_changed"):
            recovery_files.prepare(self.host, "mek", self.root)
        v = Mock()
        v.catalog.return_value = [dict(batch=self.req["batch"], complete=True, object="changed")]
        with self.assertRaisesRegex(ValueError, "snapshot_changed"):
            recovery.select(v, dict(self.req, revision="stale"))

    def test_no_double_write_after_lost_release_ack(self):
        game = Mock()

        def send(action, _):
            if action == "release":
                raise TimeoutError()

        game.call.side_effect = send
        self.assertEqual(recovery.switch(game, None, Mock(), Mock())[0], "review")
        self.assertNotIn("revert", [x.args[0] for x in game.call.call_args_list])

    def test_cluster_compensates_both_hosts_in_order(self):
        calls = []

        def call(host, action):
            calls.append(host + " " + action)
            if host == "game" and action == "start":
                raise RuntimeError("boot_failed")

        game, linux = Mock(), Mock()
        game.call.side_effect = lambda a, b: call("game", a)
        linux.call.side_effect = lambda a, b: call("linux", a)
        result = recovery.switch(game, linux, calls.append, Mock())
        self.assertEqual(result, ("reverted", "boot_failed"))
        self.assertEqual(
            calls[-6:],
            [
                "game quiesce",
                "linux revert",
                "game revert",
                "linux release",
                "game release",
                "recovery-open",
            ],
        )

    def test_interrupted_work_is_locked_without_replay(self):
        state = {"recovery": dict(self.req, state="running")}
        v, r = Mock(root=self.root, reserve=1), Mock(c={})
        v.catalog.return_value = []
        runner.tick(v, r, state, Mock())
        self.assertEqual(state["recovery"]["state"], "review")
        self.assertEqual(state["ack"], self.req["id"])
        self.assertEqual(r.call.call_count, 1)

    @unittest.skipUnless(os.environ.get("D9_TEST_KOPIA"), "Kopia")
    def test_kopia_roundtrip_and_failed_start(self):
        v = vault.Vault(self.root, os.environ["D9_TEST_KOPIA"], os.urandom(24).hex(), 1)
        v.init()

        def feed(n, dest, _):
            if n in vault.GAME:
                dest = dest / "verifyworld"
            dest.mkdir(parents=True)
            if n == "mek":
                (dest / "playerdata").mkdir()
                (dest / "playerdata/test.dat").write_bytes(b"archive player")
            (dest / "level.dat").write_bytes(b"archive")

        row = v.collect("world", self.req["batch"], feed)
        self.assertTrue(row["complete"])
        self.req["revision"] = recovery.revision(v.catalog()[0])
        r = Mock(c=dict(allowStop=True, gameRecovery="scoped@game", restoreTargets=["mek"]))
        r.hosts = {"game": self.host}
        r.factories = {"game": LocalGame}
        r.call.side_effect = lambda *args, **kw: json.dumps(self.req)
        for failure in (True, False):
            self.req["id"] = "job_" + ("4" if failure else "3") * 32
            self.host["fail"] = failure
            with patch("recovery.reserved", return_value=False):
                outcome = recovery.restore(v, r, self.req, Mock(), InProcess)
            self.assertEqual(outcome[0], "reverted" if failure else "done")
            self.assertEqual(
                (self.world / "level.dat").read_bytes(), b"current" if failure else b"archive"
            )
            self.assertEqual((self.world / "playerdata/test.dat").read_bytes(), b"current player")
            self.assertFalse((self.root / "restore-active.json").exists())

    def test_scheduler_reports_finished_job_and_does_not_repeat(self):
        req = dict(self.req, revision="f" * 64)
        v = Mock(root=self.root, reserve=1)
        v.catalog.return_value = []
        (self.root / "repo").mkdir()
        r = Mock(c=dict(allowStop=True, gameRecovery="qa@game", restoreTargets=["mek"]))
        r.call.side_effect = lambda side, op, *a, **kw: json.dumps(
            req if op == "request" else {}
        ).encode()
        t = runner.dt.datetime.now(runner.UTC8)
        state = {"hour": t.strftime("%Y%m%d%H"), "enabled": False}
        with patch("recovery.restore", return_value=("done", "")) as restore:
            for _ in range(2):
                runner.tick(v, r, state, Mock())
        restore.assert_called_once()
        self.assertEqual(state["ack"], req["id"])
        self.assertEqual(state["recovery"]["state"], "done")
        self.assertEqual(json.loads(r.call.call_args.args[2])["recovery"]["id"], req["id"])

    def test_control_keeps_new_receipt_and_protects_gate(self):
        import control

        with patch.object(control, "root", self.root), patch.object(control, "sys") as sys:
            vault.atomic(self.root / "request.json", self.req)
            sys.stdin.buffer = io.BytesIO(
                json.dumps(dict(recovery=dict(self.req, state="running"))).encode()
            )
            vault.atomic(self.root / "status.json", dict(enabled=True))
            control.main("progress")
            self.assertTrue((self.root / "request.json").exists())
            out = control.read("status.json")
            self.assertEqual(out["recovery"]["state"], "running")
            sys.stdin.buffer = io.BytesIO(self.req["id"].encode())
            with self.assertRaises(ValueError):
                control.main("recovery-gate")
            self.assertFalse((self.root / "recovering.json").exists())

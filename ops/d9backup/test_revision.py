import datetime as dt
import gzip
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import assets
import calendar6 as cal
import drill
import evidence
import game
import runner
import vault
import window
from test_backup import Panel


class Revision(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)

    def test_scoped_panel_only_uses_bound_instances_and_one_login(self):
        secret = self.dir / "account"
        secret.write_text("fixture")
        ids = {n: "id-" + n for n in window.NODES}
        paths = {n: str(self.dir / n) for n in window.NODES}
        panel = window.Panel(dict(nodes=paths, panel=dict(
            keyFile=str(secret), url="https://panel.invalid", user="worker", daemon="d", ids=ids
        )))

        def request(path, params, body=None):
            if path == "auth/token":
                return "test-session"
            if path == "auth/login":
                return {}
            self.assertEqual(path, "instance/")
            self.assertEqual(params["token"], "test-session")
            self.assertNotIn("apikey", params)
            node = params["uuid"][3:]
            if node == "login":
                raise TimeoutError()
            return dict(config=dict(cwd=paths[node]), status=3)

        panel.request = Mock(side_effect=request)
        with patch.object(window.atexit, "register"):
            self.assertEqual(panel.status(), {n: -1 if n == "login" else 3 for n in window.NODES})
        self.assertEqual(panel.request.call_count, 6)

    def test_table_only_export_requires_verified_absence_of_objects(self):
        with patch.object(game, "metadata", return_value="0 0 0") as m:
            game.check_objects({})
            m.assert_not_called()
            game.check_objects({"tablesOnly": True})
        for result in ("1 0 0", "0 1 0", "0 0 1", "", "0 0"):
            with patch.object(game, "metadata", return_value=result):
                with self.assertRaisesRegex(ValueError, "extra_database_objects"):
                    game.check_objects({"tablesOnly": True})

    def test_qa_empty_guns_and_legal_empty(self):
        def q(_):
            return "121 2 0 0 2 1 0 19"

        with self.assertRaises(ValueError):
            drill.mysql_check(q)
        data = {
            "fields": {
                "deuterium_pve.mmo_item_instances": {"count": 996},
                "deuterium_pve.mmo_weapons": {"count": 992},
                "minecraft.player_data": {"count": 19},
            }
        }
        with self.assertRaises(ValueError):
            drill.mysql_check(q, data)
        for row in data["fields"].values():
            row["count"] = 0
        self.assertEqual(
            drill.mysql_check(lambda _: "121 2 0 0 0 0 0 0", data)["items"], 0
        )

    def test_digest_rejects_missing_and_changed_rows(self):
        p = self.dir / "sample.sql"
        tables = evidence.CRITICAL["mariadb"]["deuterium_backend"].split()
        ddl = "USE " + chr(96) + "deuterium_backend" + chr(96) + ";\n"
        for table in tables:
            ddl += "CREATE TABLE " + chr(96) + table + chr(96) + " (id int);\n"

        def make(values):
            marker = "-- D9 presence 100000\n"
            p.write_text(
                marker
                + ddl
                + "INSERT INTO "
                + chr(96)
                + "identities"
                + chr(96)
                + " VALUES "
                + values
                + ";\n"
                + marker
            )
            return evidence.extract(p, "mariadb")

        full = make("(1,'a),(b'),(2,'x')")
        self.assertEqual(full["fields"]["deuterium_backend.identities"]["count"], 2)
        evidence.compare(full, make("(2,'x'),(1,'a),(b')"))
        for value in ["(1,'a),(b')", "(1,'a),(b'),(2,'z')"]:
            with self.assertRaises(ValueError):
                evidence.compare(full, make(value))
        p.write_text("-- D9 presence 100000\n" + ddl + "-- D9 presence 100000\n")
        with self.assertRaises(ValueError):
            evidence.extract(p, "mariadb")

    def test_no_alert_when_disabled(self):
        base = dt.datetime(2026, 12, 19, 2, tzinfo=runner.UTC8)

        class Clock(dt.datetime):
            @classmethod
            def now(cls, tz=None):
                return base.astimezone(tz)

        v = Mock(root=self.dir, reserve=1)
        v.catalog.return_value = []
        v.collect.return_value = {"complete": True}
        r = runner.Remote({"allowStop": False}, v)
        r.call = Mock(return_value=b"{}")
        state = {
            "failures": 3,
            "lastError": "stop_disabled",
            "incidents": {"full": {"count": 3, "reason": "stop_disabled"}},
        }
        with patch.object(runner.dt, "datetime", Clock):
            for hour, minute in [(2, 0), (2, 15), (2, 30), (5, 59), (6, 0), (6, 15)]:
                base = base.replace(hour=hour, minute=minute)
                runner.tick(v, r, state, lambda: None)
        self.assertEqual(state["failures"], 0)
        self.assertEqual(state["lastError"], "")
        self.assertFalse(
            any(c.args[1] in ("gate", "arm", "pause") for c in r.call.call_args_list)
        )
        self.assertTrue(all(c.args[0] == "database" for c in v.collect.call_args_list))
        self.assertFalse(state["fullEnabled"])

    def test_preflight_before_gate(self):
        v = Mock(root=self.dir, reserve=1)
        r = runner.Remote({"allowStop": True}, v)
        events = []

        def call(side, cmd, *a, **kw):
            events.append(cmd)
            if cmd == "manual-check":
                raise RuntimeError("players_online")

        r.call = call
        with self.assertRaises(RuntimeError):
            r.pause("manual")
        self.assertEqual(events, ["preflight", "manual-check"])
        r.batch = "test"
        r.call = Mock(side_effect=RuntimeError("restart_pending"))
        with self.assertRaises(RuntimeError):
            r.release()
        self.assertEqual(r.call.call_count, 1)
        self.assertEqual(r.batch, "test")

    def test_resources_stream_without_restoring_previous_snapshot(self):
        # An older snapshot exists on a slow disk. It must not be read during downtime.
        (self.dir / "work").mkdir()
        v = Mock(root=self.dir)
        v.catalog.return_value = [dict(scope="full", complete=True, id="old", size=1)]
        v.run.side_effect = TimeoutError
        r = runner.Remote({}, v)
        r.ssh = Mock(return_value=["ssh"])
        jar = self.dir / "test.jar"
        jar.write_bytes(b"fixture")
        dest = self.dir / "fresh"
        stream = io.BytesIO()
        with (
            patch("assets.selection", return_value=[(jar, "mods/test.jar")]),
            patch("sys.stdin", Mock(buffer=io.BytesIO(b"{}"))),
            gzip.GzipFile(fileobj=stream, mode="wb") as gz,
        ):
            assets.emit({}, "resources", gz)
        stream.seek(0)
        with patch("runner.subprocess.Popen") as popen:
            proc = popen.return_value.__enter__.return_value
            proc.stdout = stream
            proc.wait.return_value = 0
            r.pull("resources", dest, 2**20)
            proc.stdin.write.assert_called_once_with(b"{}")
        v.catalog.assert_not_called()
        v.run.assert_not_called()
        self.assertEqual((dest / "mods/test.jar").read_bytes(), jar.read_bytes())

    def test_resources_require_matching_artifacts(self):
        r = runner.Remote({}, Mock())
        r.ssh = Mock(return_value=["ssh"])
        for missing in (True, False):
            dest = self.dir / str(missing)
            dest.mkdir()
            (dest / "release-index.json").write_text(json.dumps({"test.jar": "0" * 64}))
            if not missing:
                (dest / "test.jar").write_bytes(b"invalid")
            with (
                self.subTest(missing=missing),
                patch("runner.receive"),
                patch("runner.subprocess.Popen") as popen,
            ):
                popen.return_value.__enter__.return_value.wait.return_value = 0
                with self.assertRaisesRegex(ValueError, "artifact_hash"):
                    r.pull("resources", dest, 2**20)

    def run_countdown(self, panel, node, start, path, delay=0):
        clock = [start - 10]

        def say(_, text):
            if text == cal.message(10):
                clock[0] += delay

        def wait(seconds):
            clock[0] += seconds

        panel.say.side_effect = say
        with patch.object(cal.time, "time", side_effect=lambda: clock[0]), patch.object(
            cal.time, "sleep", side_effect=wait
        ):
            cal.final_seconds(panel, node, start, path)
        panel.say.side_effect = None

    def test_slow_countdown_never_blocks_maintenance(self):
        start = cal.target(1797659000)
        path = self.dir / "schedule.json"
        nodes = sorted(window.NODES)
        cal.arm(nodes, start - 3601, path)
        panel = Mock()
        cal.announce(panel, start - 3570, path)
        self.assertEqual(panel.say.call_args.args[1], cal.message(3570))
        cal.arm(nodes, start - 40, path)
        for delay, expected in [(0, 10), (2.1, 9), (5, 6), (10, 1), (30, 1)]:
            panel.reset_mock()
            self.run_countdown(panel, nodes[0], start, path, delay)
            self.assertEqual(panel.say.call_count, expected)
            self.assertTrue(cal.confirmed(start, path))

    def test_missing_early_notice_on_one_node_blocks_until_notified(self):
        start = cal.target(1797659000)
        path = self.dir / "notice.json"
        nodes = sorted(window.NODES)
        panel = Mock()
        cal.arm(nodes, start - 75, path)
        def failed(node, text):
            if node == nodes[0]:
                raise TimeoutError()
        panel.say.side_effect = failed
        cal.announce(panel, start - 60, path)
        self.assertFalse(cal.confirmed(start, path))
        self.assertFalse(cal.read(path).get("cancel"))
        panel.say.side_effect = None
        cal.announce(panel, start - 30, path)
        self.assertTrue(cal.confirmed(start, path))
        with patch.object(cal.time, "time", return_value=start):
            cal.cancel(panel, path)
        self.assertFalse(cal.confirmed(start, path))

    def test_schedule_and_cancel(self):
        path = self.dir / "schedule.json"
        base = dt.datetime(2026, 12, 19, 6, tzinfo=cal.ZONE)
        t = base.timestamp()
        panel = Mock()
        nodes = sorted(window.NODES)
        for n in cal.OFFSETS:
            cal.arm(nodes, t - n - 1, path)
            cal.announce(panel, t - n, path)
            cal.announce(panel, t - n + 0.5, path)
        for node in nodes:
            self.run_countdown(panel, node, t, path)
        self.assertEqual(panel.say.call_count, 64)
        self.assertTrue(cal.confirmed(t, path))
        self.assertFalse(cal.confirmed(t + 60, path))
        print(
            "Beijing",
            [
                (dt.datetime.fromtimestamp(t - n, cal.ZONE).strftime("%H:%M:%S"), n)
                for n in cal.OFFSETS
            ],
            "4 nodes, 64 sends",
        )
        with patch.object(cal.time, "time", return_value=t):
            cal.cancel(panel, path)
        self.assertEqual(panel.say.call_count, 68)
        self.assertFalse(cal.confirmed(t, path))
        self.assertEqual(runner.due({"fullEnabled": True}, base), ["full"])
        self.assertEqual(
            runner.due({"fullEnabled": True, "attemptDay": "20261219"}, base), []
        )
        self.assertEqual(
            runner.due(
                {"fullEnabled": True, "hour": "2026121906"}, base.replace(minute=15)
            ),
            [],
        )

    def test_missing_storage_after_countdown(self):
        path = self.dir / "plan.json"
        at = cal.target(1797659000)
        cal.arm(["login"], at - 3601, path)
        cal.arm(["login"], at - 32, path)
        panel = Mock()
        cal.announce(panel, at - 30, path)
        with patch.object(cal.time, "time", return_value=at + 62):
            for _ in range(2):
                cal.check_missed(panel, at + 62, path)
        self.assertTrue(cal.read(path)["cancel"])
        self.assertEqual(panel.say.call_count, 2)

    def test_quit_uses_committed_session_not_restore_receipt(self):
        self.assertNotIn("dc_sync_save_receipts", window.SAVED_SQL)
        self.assertIn("OCTET_LENGTH(p.player_nbt)>0", window.SAVED_SQL)
        with patch.object(window, "metadata", return_value="a:d:n:1\nb:d:n:2"):
            sessions = window.active_sessions({})
            window.verify_sessions({}, sessions)
        for missing in ["", "a:d:n:1", "a:d:n:1 b:d:other:2", "a:d:n:1 b:d:n:3"]:
            with patch.object(window, "metadata", return_value=missing):
                with self.assertRaisesRegex(Exception, "save_unconfirmed"):
                    window.verify_sessions({}, sessions)
        with patch.object(window, "metadata", return_value="unsettled"):
            with self.assertRaisesRegex(Exception, "sync_busy"):
                window.active_sessions({})

    def test_one_node_failure_never_blocks_others(self):
        p = Panel()
        p.states = {n: 0 for n in window.NODES}
        path = self.dir / "state.json"
        vault.atomic(path, dict(stopping=list(window.NODES), deadline=0))
        send = p.send

        def flaky(n, verb):
            if n == "login":
                raise ConnectionError()
            send(n, verb)

        p.send = flaky
        with self.assertRaises(RuntimeError):
            window.resume(p, path, True)
        self.assertEqual(json.loads(path.read_text())["stopping"], ["login"])
        self.assertTrue(all(p.states[n] == 3 for n in ("mek", "amiya", "odyssey")))
        p.send = send
        p.ready = lambda n: False
        with self.assertRaises(RuntimeError):
            window.resume(p, path, True)
        p.ready = lambda n: True
        window.resume(p, path, True)
        self.assertFalse(path.exists())
        self.assertEqual(len(p.events), 4)

    def test_missing_instance_does_not_hide_other_nodes(self):
        ids = {n: n for n in window.NODES}
        cfg = {"nodes": {n: str(self.dir / n) for n in ids}}
        panel = window.Panel.__new__(window.Panel)
        panel.c, panel.panel = cfg, {"ids": ids}
        panel.api = Mock(
            return_value={
                "data": [
                    {"instanceUuid": n, "status": 0, "config": {"cwd": path}}
                    for n, path in cfg["nodes"].items()
                    if n != "login"
                ]
            }
        )
        self.assertEqual(
            panel.status(), {"login": -1, "amiya": 0, "odyssey": 0, "mek": 0}
        )

    def test_unavailable_panel_retry(self):
        p = Panel()
        p.states["login"] = 0
        path = self.dir / "state.json"
        vault.atomic(path, dict(stopping=["login"], deadline=0))
        with patch.object(p, "status", side_effect=ConnectionError()):
            with self.assertRaises(ConnectionError):
                window.resume(p, path, True)
        self.assertTrue(path.exists())
        window.resume(p, path, True)
        self.assertEqual(p.events, [("login", "open")])

    def test_runtime_files_are_not_restored(self):
        root = self.dir / "deuterium-gateway"
        root.mkdir()
        for name in ("d9-accepted", "d9-maintenance", "d9-recovery", "d9-recovery-accepted", "config.json", "latest.log.0.lck"):
            (root / name).touch()
        self.assertEqual([p.name for p, _ in assets.files(self.dir, "velocity/plugins")], ["config.json"])

    def test_cp_exclusions(self):
        root = self.dir / "CoreProtect"
        root.mkdir()
        for name in (
            "database.db",
            "database.db-shm",
            "database.db-wal",
            "database.db-journal",
            "purge.tmp",
            "config.yml",
            "language.yml",
        ):
            (root / name).touch()
        (self.dir / "CoreProtect-CE.jar").touch()
        kept = [p.name for p, _ in assets.files(self.dir, "amiya/plugins")]
        self.assertEqual(
            sorted(kept), ["CoreProtect-CE.jar", "config.yml", "language.yml"]
        )


if __name__ == "__main__":
    unittest.main()

import contextlib
import importlib.util
import io
import socket
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parents[1]))
spec = importlib.util.spec_from_file_location(
    "dataset", Path(__file__).parents[1] / "dataset.py"
)
dataset = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dataset)

ID = "12345678-1234-4234-8234-123456789abc"
ITEM = {
    "id": ID,
    "name": "friends",
    "volumes": {"database": "db-volume", "audio": "audio-volume"},
}


class DatasetTests(unittest.TestCase):
    def test_inventory_uses_paired_volume_labels_and_ignores_invalid_ids(self):
        def volume(role, ident=ID):
            return {
                "Name": f"volume-{role}",
                "Labels": {
                    "io.kevbot.id": ident,
                    "io.kevbot.name": "friends",
                    "io.kevbot.role": role,
                },
            }

        with patch.object(
            dataset,
            "volumes",
            return_value=[
                volume("database"),
                volume("audio"),
                volume("database", "../bad"),
            ],
        ):
            found = dataset.inventory()
        self.assertEqual(len(found), 1)
        self.assertEqual(
            found[0]["volumes"],
            {"database": "volume-database", "audio": "volume-audio"},
        )

    def test_selection_rejects_different_docker_engine(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "selection.json"
            path.write_text(
                '{"id":"12345678-1234-4234-8234-123456789abc","engine_id":"engine-one"}'
            )
            with (
                patch.object(dataset, "selection_path", return_value=path),
                patch.object(dataset, "find_dataset") as find,
            ):
                with (
                    contextlib.redirect_stderr(io.StringIO()),
                    self.assertRaises(SystemExit),
                ):
                    dataset.read_selection("engine-two")
                find.assert_not_called()

    def test_runtime_environment_reads_ports_from_compose_environment(self):
        with tempfile.TemporaryDirectory() as directory:
            env_file = Path(directory) / "local.env"
            env_file.write_text("KEVBOT_FRONTEND_PORT=3600\nKEVBOT_API_PORT=3601\n")
            credentials = {
                "db_password": "db",
                "jwt_secret": "jwt",
                "bot_key": "bot",
                "dev_secret": "dev",
            }
            with (
                patch.object(dataset, "require_complete", return_value=credentials),
                patch.object(dataset, "compose") as compose,
            ):
                compose.return_value.stdout = (
                    "KEVBOT_FRONTEND_PORT=3600\nKEVBOT_API_PORT=3601\n"
                )
                env, selected_file = dataset.runtime_environment(ITEM, env_file)
            self.assertEqual(env["DATASET_FRONTEND_PORT"], "3600")
            self.assertEqual(env["DATASET_API_PORT"], "3601")
            self.assertEqual(selected_file, env_file)
            self.assertEqual(compose.call_args.args[2], ["config", "--environment"])

    def test_version_mismatch_stops_services_without_migrating(self):
        with (
            patch.object(
                dataset,
                "runtime_environment",
                return_value=(
                    {
                        "DATASET_FRONTEND_PORT": "3600",
                        "DATASET_API_PORT": "3601",
                    },
                    None,
                ),
            ),
            patch.object(dataset, "verify_owner"),
            patch.object(dataset, "ensure_volumes_available"),
            patch.object(dataset, "running_runtime", return_value=[]),
            patch.object(dataset.socket, "socket") as probe,
            patch.object(dataset, "wait_mysql"),
            patch.object(dataset, "schema_version", return_value="2.15.0"),
            patch.object(dataset, "expected_schema", return_value="2.16.0"),
            patch.object(dataset, "compose") as compose,
        ):
            probe.return_value.__enter__.return_value.bind.return_value = None
            probe.return_value.__enter__.return_value.connect_ex.return_value = (
                dataset.errno.ECONNREFUSED
            )
            with (
                contextlib.redirect_stderr(io.StringIO()),
                self.assertRaises(SystemExit),
            ):
                dataset.up(ITEM, "dummy")
            operations = [call.args[2] for call in compose.call_args_list]
            self.assertEqual(
                operations, [["up", "-d", "db", "storage"], ["stop", "db", "storage"]]
            )

    def test_port_check_rejects_live_listener(self):
        for host in ("127.0.0.1", "0.0.0.0"):
            with self.subTest(host=host), socket.socket() as listener:
                listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                listener.bind((host, 0))
                listener.listen(2)
                port = listener.getsockname()[1]
                with (
                    contextlib.redirect_stderr(io.StringIO()),
                    self.assertRaises(SystemExit),
                ):
                    dataset.ensure_port_available(str(port))

    def test_port_check_allows_reuse_after_recent_connection(self):
        with socket.socket() as listener:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            listener.bind(("127.0.0.1", 0))
            listener.listen(1)
            port = listener.getsockname()[1]
            with socket.create_connection(("127.0.0.1", port)) as client:
                connection, _ = listener.accept()
                connection.close()
                client.recv(1)
        dataset.ensure_port_available(str(port))

    def test_port_check_rejects_invalid_ports(self):
        for value in ("0", "65536", "not-a-port"):
            with (
                contextlib.redirect_stderr(io.StringIO()),
                self.assertRaises(SystemExit),
            ):
                dataset.ensure_port_available(value)

    def test_delete_refuses_attached_volumes(self):
        with (
            patch.object(dataset, "output", return_value="container-id"),
            patch.object(dataset, "run") as run,
        ):
            with (
                contextlib.redirect_stderr(io.StringIO()),
                self.assertRaises(SystemExit),
            ):
                dataset.delete(ITEM, True)
            run.assert_not_called()

    def test_create_duplicate_name_never_creates_volumes(self):
        with (
            patch.object(dataset, "ensure_stopped"),
            patch.object(dataset, "inventory", return_value=[ITEM]),
            patch.object(dataset, "run") as run,
        ):
            with (
                contextlib.redirect_stderr(io.StringIO()),
                self.assertRaises(SystemExit),
            ):
                dataset.create("friends", None, None, "engine")
            run.assert_not_called()


if __name__ == "__main__":
    unittest.main()

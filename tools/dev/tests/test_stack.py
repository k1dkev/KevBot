import contextlib
import importlib.util
import io
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "local_stack", Path(__file__).parents[1] / "stack.py"
)
stack = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stack)


def config():
    return {
        "services": {
            "api": {
                "environment": {
                    "DB_CONNECTION_STRING": "mysql://root:test@db:23306/kevbot_local",
                    "GCP_API_ENDPOINT": "http://fake-gcs-server:4443",
                    "GCP_TRACKS_BUCKET_NAME": "kevbot-local",
                    "NODE_ENV": "development",
                    "DEV_ROUTES_ALLOWED": "true",
                    "DEV_AUTH_SECRET": "test",
                }
            },
            "db": {
                "environment": {
                    "MYSQL_DATABASE": "kevbot_local",
                    "MYSQL_TCP_PORT": "23306",
                    "MYSQL_ROOT_PASSWORD": "test",
                }
            },
            "frontend": {
                "environment": {
                    "NEXT_PUBLIC_API_URL": "http://localhost:3001",
                    "NEXT_PUBLIC_FRONTEND_URL": "http://localhost:3000",
                    "NEXT_PUBLIC_DISCORD_OAUTH2_CLIENT_ID": "test",
                }
            },
        }
    }


class LocalValidationTests(unittest.TestCase):
    def test_accepts_local_services(self):
        self.assertEqual(stack.validate_local(config()), "kevbot-local")

    def test_rejects_hosted_database_and_storage(self):
        for key, value in [
            (
                "DB_CONNECTION_STRING",
                "mysql://root:test@hosted.example:23306/kevbot_local",
            ),
            ("GCP_API_ENDPOINT", "https://storage.googleapis.com"),
        ]:
            settings = config()
            settings["services"]["api"]["environment"][key] = value
            with (
                self.subTest(key=key),
                contextlib.redirect_stderr(io.StringIO()),
                self.assertRaises(SystemExit),
            ):
                stack.validate_local(settings)

    def test_rejects_unsafe_bucket_or_disabled_dev_login(self):
        for key, value in [
            ("GCP_TRACKS_BUCKET_NAME", "../outside"),
            ("DEV_ROUTES_ALLOWED", "false"),
        ]:
            settings = config()
            settings["services"]["api"]["environment"][key] = value
            with (
                self.subTest(key=key),
                contextlib.redirect_stderr(io.StringIO()),
                self.assertRaises(SystemExit),
            ):
                stack.validate_local(settings)


if __name__ == "__main__":
    unittest.main()

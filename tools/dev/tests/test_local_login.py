import contextlib
import importlib.util
import os
from pathlib import Path
import socket
from threading import Thread
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Response:
    headers = {"Set-Cookie": "session=test; Path=/"}

    def close(self):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass


class LocalLoginTests(unittest.TestCase):
    def test_idle_connection_does_not_block_login(self):
        with patch.dict(
            os.environ,
            {
                "DEV_AUTH_SECRET": "test",
                "KEVBOT_API_PORT": "3001",
                "NEXT_PUBLIC_FRONTEND_URL": "http://localhost:3000",
            },
        ):
            spec = importlib.util.spec_from_file_location(
                "local_login", Path(__file__).parents[1] / "local_login.py"
            )
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
        with patch.object(module, "post", return_value=Response()):
            server = module.ThreadingHTTPServer(("127.0.0.1", 0), module.Handler)
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                with socket.create_connection(server.server_address) as idle:
                    idle.sendall(b"GET / HTTP/1.1\r\nHost: localhost\r\n")
                    with self.assertRaises(HTTPError) as response:
                        build_opener(NoRedirect).open(
                            f"http://127.0.0.1:{server.server_port}/", timeout=2
                        )
                    self.assertEqual(response.exception.code, 303)
                    self.assertEqual(
                        response.exception.headers["Location"],
                        "http://localhost:3000/upload",
                    )
                    response.exception.close()
            finally:
                with contextlib.suppress(Exception):
                    server.shutdown()
                    server.server_close()
                thread.join(timeout=2)


if __name__ == "__main__":
    unittest.main()

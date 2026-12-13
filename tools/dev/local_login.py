"""Create a disposable local session for manually inspecting the dev frontend."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

DEV_SECRET = os.environ["DEV_AUTH_SECRET"]
API_PORT = int(os.environ["KEVBOT_API_PORT"])
FRONTEND_URL = os.environ["NEXT_PUBLIC_FRONTEND_URL"].rstrip("/")
DISCORD_ID = "123456789012345678"


def post(path, body):
    request = Request(
        f"http://api:{API_PORT}/v1/dev/" + path,
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "x-dev-auth-secret": DEV_SECRET},
        method="POST",
    )
    return urlopen(request, timeout=5)


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            try:
                post(
                    "users",
                    {"discord_id": DISCORD_ID, "discord_username": "localpreview"},
                ).close()
            except HTTPError as error:
                if error.code != 409:
                    raise
            with post("sessions", {"discord_id": DISCORD_ID}) as response:
                cookie = response.headers.get("Set-Cookie")
                if not cookie:
                    raise ValueError("No session cookie")
            self.send_response(303)
            self.send_header("Set-Cookie", cookie)
            self.send_header("Location", FRONTEND_URL + "/preview")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
        except (HTTPError, URLError, TimeoutError, ValueError):
            self.send_error(503, "Local API not ready; try again shortly")


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 4302), Handler).serve_forever()

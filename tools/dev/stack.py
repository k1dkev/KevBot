#!/usr/bin/env python3
"""Start the disposable local Compose stack without targeting hosted services."""

import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parents[2]
PROJECT = "kevbot-local"
SERVICES = {"db", "fake-gcs-server", "api", "frontend", "migration", "local-login"}


def fail(message):
    print(f"Local stack: {message}", file=sys.stderr)
    raise SystemExit(1)


def run(args, **kwargs):
    return subprocess.run(args, cwd=ROOT, check=True, **kwargs)


def check_docker_is_local():
    host_override = os.environ.get("DOCKER_HOST")
    if host_override and not host_override.startswith("unix://"):
        fail("DOCKER_HOST must point to a local Unix socket.")
    if host_override:
        return
    context = run(["docker", "context", "inspect"], capture_output=True, text=True)
    host = json.loads(context.stdout)[0]["Endpoints"]["docker"]["Host"]
    if not host.startswith("unix://"):
        fail("The active Docker context must use a local Unix socket.")


def compose_base(env_path):
    return [
        "docker",
        "compose",
        "--env-file",
        str(env_path),
        "-p",
        PROJECT,
        "-f",
        "docker-compose.dev.yml",
        "-f",
        "docker-compose.local.yml",
    ]


def config_for(compose):
    result = run(
        compose + ["config", "--format", "json"], capture_output=True, text=True
    )
    return json.loads(result.stdout)


def validate_local(config):
    services = config["services"]
    api = services["api"]["environment"]
    db = services["db"]["environment"]
    frontend = services["frontend"]["environment"]
    try:
        database = urlparse(api.get("DB_CONNECTION_STRING") or "")
        storage = urlparse(api.get("GCP_API_ENDPOINT") or "")
        valid_db = (
            database.scheme == "mysql"
            and database.hostname == "db"
            and database.port == int(db["MYSQL_TCP_PORT"])
            and database.path == "/" + db["MYSQL_DATABASE"]
            and unquote(database.username or "") == "root"
            and unquote(database.password or "") == db["MYSQL_ROOT_PASSWORD"]
            and not database.query
            and not database.fragment
        )
        valid_storage = (
            storage.scheme == "http"
            and storage.hostname == "fake-gcs-server"
            and storage.port == 4443
        )
        valid_bucket = re.fullmatch(
            r"[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]",
            api.get("GCP_TRACKS_BUCKET_NAME") or "",
        )
        valid_frontend = all(
            frontend.get(key)
            for key in (
                "NEXT_PUBLIC_API_URL",
                "NEXT_PUBLIC_FRONTEND_URL",
                "NEXT_PUBLIC_DISCORD_OAUTH2_CLIENT_ID",
            )
        )
    except (ValueError, KeyError, TypeError):
        valid_db = valid_storage = valid_bucket = valid_frontend = False
    if (
        not valid_db
        or not valid_storage
        or not valid_bucket
        or not valid_frontend
        or api.get("NODE_ENV") != "development"
        or api.get("DEV_ROUTES_ALLOWED") != "true"
        or not api.get("DEV_AUTH_SECRET")
    ):
        fail(
            "The env file must configure local db and fake-gcs-server, development mode, dev routes, and frontend settings. See .env.local-stack.example."
        )
    return api["GCP_TRACKS_BUCKET_NAME"]


def check_container_collisions(config):
    for service in config["services"].values():
        name = service.get("container_name")
        if not name:
            continue
        inspected = subprocess.run(
            ["docker", "inspect", name], capture_output=True, text=True
        )
        if inspected.returncode:
            continue
        labels = json.loads(inspected.stdout)[0].get("Config", {}).get("Labels") or {}
        if labels.get("com.docker.compose.project") != PROJECT:
            fail(
                f"Container {name} belongs to another project. Stop that stack before starting this one."
            )


def start(compose, config):
    bucket = validate_local(config)
    check_container_collisions(config)
    (ROOT / "gcloud" / "data" / bucket).mkdir(parents=True, exist_ok=True)
    run(compose + ["up", "-d", "db", "fake-gcs-server"])
    print("Waiting for local MySQL...", flush=True)
    for _ in range(60):
        ready = subprocess.run(
            compose
            + [
                "exec",
                "-T",
                "db",
                "sh",
                "-c",
                'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqladmin ping -h 127.0.0.1 -P "$MYSQL_TCP_PORT" -u root --silent',
            ],
            cwd=ROOT,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if ready.returncode == 0:
            break
        time.sleep(1)
    else:
        fail("MySQL did not become ready; run just logs to inspect it.")
    run(compose + ["run", "--rm", "--build", "migration", "migrate", "/app/migration"])
    run(compose + ["up", "-d", "api", "frontend", "local-login"])
    print("Stack started. Frontend: http://localhost:3000", flush=True)
    print(
        "Local test login: http://localhost:4302 (retry if the API is still starting).",
        flush=True,
    )
    print(
        "First startup may take a moment. Use just status or just logs to check readiness.",
        flush=True,
    )


def main():
    if len(sys.argv) < 3 or sys.argv[1] not in {"up", "down", "status", "logs"}:
        fail("Usage: stack.py up|down|status|logs ENV_FILE [SERVICE]")
    action = sys.argv[1]
    env_path = Path(sys.argv[2]).expanduser()
    if not env_path.is_absolute():
        env_path = ROOT / env_path
    if not env_path.is_file():
        fail(
            "Env file not found. Copy .env.local-stack.example to .env.local-stack or pass a path."
        )
    check_docker_is_local()
    compose = compose_base(env_path)
    config = config_for(compose)
    if action == "up":
        start(compose, config)
    elif action == "down":
        run(compose + ["down"])
    elif action == "status":
        run(compose + ["ps"])
    else:
        service = sys.argv[3] if len(sys.argv) > 3 else ""
        if service and service not in SERVICES:
            fail(
                "Unknown service. Choose db, fake-gcs-server, api, frontend, migration, or local-login."
            )
        run(compose + ["logs", "--follow"] + ([service] if service else []))


if __name__ == "__main__":
    try:
        main()
    except FileNotFoundError:
        fail("Docker is not installed or not on PATH.")
    except subprocess.CalledProcessError:
        fail("A Docker Compose command failed. Check the messages above.")

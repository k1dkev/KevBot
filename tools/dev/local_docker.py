"""Helpers for restricting development commands to a local Docker engine."""

import json
import os
import subprocess
import sys


def check_docker_is_local():
    override = os.environ.get("DOCKER_HOST")
    if override:
        if not override.startswith("unix://"):
            print(
                "Local stack: DOCKER_HOST must point to a local Unix socket.",
                file=sys.stderr,
            )
            raise SystemExit(1)
        return
    result = subprocess.run(
        ["docker", "context", "inspect"], check=True, capture_output=True, text=True
    )
    host = json.loads(result.stdout)[0]["Endpoints"]["docker"]["Host"]
    if not host.startswith("unix://"):
        print(
            "Local stack: the Docker context must use a local Unix socket.",
            file=sys.stderr,
        )
        raise SystemExit(1)

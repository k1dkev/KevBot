#!/usr/bin/env python3
"""Create a separate, local-only v1 snapshot rehearsal from supplied files."""

import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import secrets
import shutil
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen
import zipfile

from stack import ROOT, check_docker_is_local

PROJECT = "kevbot-v1-seed"
STATE = ROOT / "tmp" / "v1-seed"
COMPOSE = ["docker", "compose", "-p", PROJECT, "-f", "docker-compose.v1-seed.yml"]
BUCKET = "kevbot-seed-audio"


def fail(message):
    print(f"V1 seed: {message}", file=sys.stderr)
    raise SystemExit(1)


def run(args, **kwargs):
    return subprocess.run(args, cwd=ROOT, check=True, **kwargs)


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def environment():
    try:
        credentials = json.loads((STATE / "credentials.json").read_text())
    except (OSError, ValueError):
        fail("Local setup state is missing or invalid.")
    return {**os.environ, **credentials, "SEED_STAGING_DIR": str(STATE)}


def compose(args, env, **kwargs):
    return run(COMPOSE + args, env=env, **kwargs)


def wait_mysql(env):
    for _ in range(90):
        result = subprocess.run(
            COMPOSE
            + [
                "exec",
                "-T",
                "db",
                "sh",
                "-c",
                'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqladmin ping -h 127.0.0.1 -u root --silent',
            ],
            cwd=ROOT,
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if result.returncode == 0:
            return
        time.sleep(1)
    fail("MySQL did not become ready. The isolated setup is retained for inspection.")


def wait_storage():
    for _ in range(60):
        try:
            with urlopen("http://127.0.0.1:5443/storage/v1/b", timeout=2):
                return
        except (OSError, URLError):
            time.sleep(1)
    fail("Local object storage did not become ready.")


def archive_files(archive):
    files = {}
    for entry in archive.infolist():
        if entry.is_dir():
            continue
        name = PurePosixPath(entry.filename)
        if name.is_absolute() or ".." in name.parts or "\\" in entry.filename:
            fail("The audio archive contains an unsafe path.")
        if name.suffix.lower() != ".mp3":
            fail("The audio archive must contain MP3 files only.")
        if entry.flag_bits & 1 or name.stem in files:
            fail("The audio archive contains encrypted files or duplicate track names.")
        files[name.stem] = entry
    if not files:
        fail("The audio archive contains no MP3 files.")
    return files


def mappings(env):
    command = 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot --batch --skip-column-names kevbot_seed -e "SELECT id, HEX(name) FROM tracks WHERE deleted_at IS NULL ORDER BY id"'
    result = compose(
        ["exec", "-T", "db", "sh", "-c", command], env, capture_output=True, text=True
    )
    result_map = {}
    for line in result.stdout.splitlines():
        track_id, encoded_name = line.split("\t")
        name = bytes.fromhex(encoded_name).decode("utf-8")
        if not track_id.isdigit() or name in result_map:
            fail("The migrated database has invalid or duplicate track names.")
        result_map[name] = int(track_id)
    return result_map


def put_audio(archive_path, env):
    tracks = mappings(env)
    with zipfile.ZipFile(archive_path) as archive:
        files = archive_files(archive)
        if set(tracks) != set(files):
            fail(
                f"Audio/DB mismatch: {len(set(tracks) - set(files))} tracks missing audio and {len(set(files) - set(tracks))} extra MP3s. Nothing was uploaded."
            )
        bucket_request = Request(
            "http://127.0.0.1:5443/storage/v1/b?project=local",
            data=json.dumps({"name": BUCKET}).encode(),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urlopen(bucket_request, timeout=10):
                pass
        except HTTPError as error:
            if error.code != 409:
                raise
        total = len(tracks)
        for index, (name, track_id) in enumerate(tracks.items(), 1):
            key = quote(f"{track_id}.mp3", safe="")
            with archive.open(files[name]) as entry:
                data = entry.read()
            req = Request(
                f"http://127.0.0.1:5443/upload/storage/v1/b/{BUCKET}/o?uploadType=media&name={key}",
                data=data,
                headers={"Content-Type": "audio/mpeg"},
                method="POST",
            )
            with urlopen(req, timeout=30):
                pass
            if index % 250 == 0 or index == total:
                print(f"Copied {index}/{total} MP3s into local storage.", flush=True)
    return total


def start(sql, audio):
    if not sql.is_file() or not audio.is_file():
        fail("Provide an existing v1 SQL seed and audio ZIP.")
    if not zipfile.is_zipfile(audio):
        fail("The audio input is not a ZIP archive.")
    with zipfile.ZipFile(audio) as archive:
        archive_files(archive)
    hashes = {"sql_sha256": sha256(sql), "audio_sha256": sha256(audio)}
    if STATE.exists():
        marker = STATE / "manifest.json"
        if not marker.is_file():
            fail(
                f"An incomplete setup already exists at {STATE}. Preserve it and inspect before retrying."
            )
        manifest = json.loads(marker.read_text())
        if any(manifest.get(k) != v for k, v in hashes.items()):
            fail(
                "This setup was created from different seed files. Existing data was not changed."
            )
        env = environment()
        shutil.copytree(
            ROOT / "db" / "migration" / "migrations",
            STATE / "migration" / "migrations",
            dirs_exist_ok=True,
        )
        compose(["up", "-d", "db", "storage"], env)
        wait_mysql(env)
        compose(
            ["run", "--rm", "--build", "migration", "migrate", "/app/migration"], env
        )
        compose(["up", "-d", "api", "frontend", "local-login"], env)
        print("Existing v1-seeded stack started: http://localhost:4402", flush=True)
        return
    for volume in (f"{PROJECT}_seed-db", f"{PROJECT}_seed-storage"):
        found = subprocess.run(
            ["docker", "volume", "inspect", volume],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if found.returncode == 0:
            fail(
                f"Volume {volume} already exists without matching setup state. Existing data was not changed."
            )
    STATE.mkdir(parents=True, mode=0o700)
    credentials = {
        key: secrets.token_hex(24)
        for key in (
            "SEED_DB_PASSWORD",
            "SEED_JWT_SECRET",
            "SEED_BOT_KEY",
            "SEED_DEV_SECRET",
        )
    }
    credential_file = STATE / "credentials.json"
    credential_file.write_text(json.dumps(credentials))
    credential_file.chmod(0o600)
    migration = STATE / "migration"
    migration.mkdir(mode=0o700)
    shutil.copytree(ROOT / "db" / "migration" / "baseline", migration / "baseline")
    shutil.copytree(ROOT / "db" / "migration" / "migrations", migration / "migrations")
    shutil.copyfile(sql, migration / "1.2.0__seed__local.sql")
    (migration / "1.2.0__seed__local.sql").chmod(0o600)
    env = environment()
    compose(["up", "-d", "db", "storage"], env)
    wait_mysql(env)
    wait_storage()
    print("Importing v1 data and applying database migrations...", flush=True)
    compose(["run", "--rm", "--build", "migration", "migrate", "/app/migration"], env)
    count = put_audio(audio, env)
    manifest = {"format": 1, **hashes, "track_count": count}
    (STATE / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    compose(["up", "-d", "api", "frontend", "local-login"], env)
    print(
        f"Seeded {count} tracks. Open http://localhost:4402 when the services are ready.",
        flush=True,
    )


def main():
    check_docker_is_local()
    if len(sys.argv) == 4 and sys.argv[1] == "up":
        start(
            Path(sys.argv[2]).expanduser().resolve(),
            Path(sys.argv[3]).expanduser().resolve(),
        )
    elif len(sys.argv) == 2 and sys.argv[1] in {"down", "status"}:
        env = environment()
        compose(["down"] if sys.argv[1] == "down" else ["ps"], env)
    else:
        fail("Usage: v1_seed.py up SQL_FILE AUDIO_ZIP | down | status")


if __name__ == "__main__":
    try:
        main()
    except (
        OSError,
        ValueError,
        subprocess.CalledProcessError,
        zipfile.BadZipFile,
        HTTPError,
    ) as error:
        print(
            f"V1 seed: setup failed ({type(error).__name__}); isolated state was retained for inspection.",
            file=sys.stderr,
        )
        raise SystemExit(1)

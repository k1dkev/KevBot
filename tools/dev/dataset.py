#!/usr/bin/env python3
"""Manage local datasets using Docker volume labels and per-worktree selection."""

import argparse
import contextlib
import fcntl
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen
import uuid
import zipfile

from gcs_seeds import download_seed, list_seeds, publish_seed
from local_docker import check_docker_is_local
from seed_inputs import SeedInputError, archive_files, sha256

ROOT = Path(__file__).resolve().parents[2]

LABEL = "io.kevbot.dataset"
RUNTIME = "kevbot-dev"
BUCKET = "kevbot-audio"
COMPOSE_FILE = ROOT / "docker-compose.datasets.yml"


def fail(message):
    print(f"Dataset: {message}", file=sys.stderr)
    raise SystemExit(1)


def run(args, **kwargs):
    kwargs.setdefault("check", True)
    return subprocess.run(args, cwd=ROOT, **kwargs)


def output(args):
    return run(args, capture_output=True, text=True).stdout.strip()


def git_path(*args):
    path = Path(output(["git", "rev-parse", *args]))
    return path if path.is_absolute() else ROOT / path


def common_dir():
    return git_path("--git-common-dir") / "kevbot"


def selection_path():
    return git_path("--git-path", "kevbot-selected-dataset.json")


def local_engine():
    check_docker_is_local()
    return output(["docker", "info", "--format", "{{.ID}}"]), output(
        ["docker", "context", "show"]
    )


@contextlib.contextmanager
def locked():
    directory = common_dir()
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (directory / "dataset.lock").open("a") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


def credentials_file(dataset_id):
    return common_dir() / "datasets" / f"{dataset_id}.json"


def write_private(path, value):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    temp = path.with_name(path.name + ".tmp")
    descriptor = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(descriptor, "w") as stream:
        json.dump(value, stream, indent=2)
        stream.write("\n")
    os.replace(temp, path)


def load_credentials(dataset_id):
    try:
        return json.loads(credentials_file(dataset_id).read_text())
    except (OSError, ValueError):
        fail(
            "The dataset credentials are missing from the shared Git directory. Volumes were not changed."
        )


def volumes():
    ids = output(["docker", "volume", "ls", "-q", "--filter", f"label={LABEL}=true"])
    if not ids:
        return []
    raw = json.loads(output(["docker", "volume", "inspect", *ids.splitlines()]))
    return raw


def inventory():
    groups = {}
    for volume in volumes():
        labels = volume.get("Labels") or {}
        dataset_id = labels.get("io.kevbot.id")
        name = labels.get("io.kevbot.name")
        role = labels.get("io.kevbot.role")
        if not dataset_id or not name or role not in {"database", "audio"}:
            continue
        try:
            if str(uuid.UUID(dataset_id)) != dataset_id or not re.fullmatch(
                r"[a-z0-9][a-z0-9_-]{0,31}", name
            ):
                continue
        except ValueError:
            continue
        item = groups.setdefault(
            dataset_id, {"id": dataset_id, "name": name, "volumes": {}}
        )
        if item["name"] != name or role in item["volumes"]:
            fail(
                "Conflicting Docker volume labels found; inspect volumes before continuing."
            )
        item["volumes"][role] = volume["Name"]
    return list(groups.values())


def find_dataset(name_or_id):
    found = [item for item in inventory() if name_or_id in {item["name"], item["id"]}]
    if not found:
        fail(f"Dataset '{name_or_id}' was not found in the current Docker context.")
    if len(found) != 1:
        fail(f"Dataset '{name_or_id}' is ambiguous; inspect Docker volume labels.")
    return found[0]


def require_complete(item):
    if set(item["volumes"]) != {"database", "audio"}:
        fail(f"Dataset '{item['name']}' has a missing volume; no changes were made.")
    credentials = load_credentials(item["id"])
    if credentials.get("status") != "ready":
        fail(
            f"Dataset '{item['name']}' is incomplete; inspect it or delete it explicitly."
        )
    return credentials


def read_selection(engine_id):
    try:
        selected = json.loads(selection_path().read_text())
    except (OSError, ValueError):
        fail("No dataset selected in this worktree. Use 'just dataset use <name>'.")
    if selected.get("engine_id") != engine_id:
        fail(
            "This worktree's selected dataset belongs to a different Docker engine. Use 'just dataset list' and select one for this context."
        )
    return find_dataset(selected.get("id", ""))


def select(item, engine_id):
    require_complete(item)
    write_private(selection_path(), {"id": item["id"], "engine_id": engine_id})
    print(f"Selected dataset '{item['name']}' for this worktree.")


def running_runtime():
    ids = output(
        [
            "docker",
            "ps",
            "-q",
            "--filter",
            f"label=com.docker.compose.project={RUNTIME}",
        ]
    )
    return json.loads(output(["docker", "inspect", *ids.splitlines()])) if ids else []


def ensure_stopped():
    if running_runtime():
        fail(
            "A KevBot development stack is running. Stop it with 'just down' in its worktree first."
        )


def env_for(item, credentials, migrations, frontend_port=None, api_port=None):
    return {
        **os.environ,
        "DATASET_ID": item["id"],
        "DATASET_DB_VOLUME": item["volumes"]["database"],
        "DATASET_AUDIO_VOLUME": item["volumes"]["audio"],
        "DATASET_DB_PASSWORD": credentials["db_password"],
        "DATASET_JWT_SECRET": credentials["jwt_secret"],
        "DATASET_BOT_KEY": credentials["bot_key"],
        "DATASET_DEV_SECRET": credentials["dev_secret"],
        "DATASET_MIGRATIONS": str(migrations),
        "DATASET_FRONTEND_PORT": frontend_port
        or os.environ.get("KEVBOT_FRONTEND_PORT", "3000"),
        "DATASET_API_PORT": api_port or os.environ.get("KEVBOT_API_PORT", "3001"),
    }


def compose(project, env, args, env_file=None, **kwargs):
    command = ["docker", "compose", "-p", project]
    if env_file:
        command += ["--env-file", str(env_file)]
    else:
        # Never load an unrelated worktree's .env while initializing data.
        command += ["--env-file", str(ROOT / ".env.local-stack.example")]
    return run(command + ["-f", str(COMPOSE_FILE), *args], env=env, **kwargs)


def wait_mysql(project, env, env_file=None):
    command = (
        'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqladmin ping -h 127.0.0.1 -u root --silent'
    )
    for _ in range(90):
        result = compose(
            project,
            env,
            ["exec", "-T", "db", "sh", "-c", command],
            env_file,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
        )
        if result.returncode == 0:
            return
        time.sleep(1)
    fail("MySQL did not become ready; the dataset was retained.")


def db_query(project, env, sql, env_file=None):
    # SQL is supplied on stdin, never interpolated into a shell command.
    command = 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot --batch --skip-column-names kevbot'
    return compose(
        project,
        env,
        ["exec", "-T", "db", "sh", "-c", command],
        env_file,
        input=sql,
        capture_output=True,
        text=True,
    ).stdout


def schema_version(project, env, env_file=None):
    return db_query(
        project,
        env,
        "SELECT version FROM schema_version ORDER BY id DESC LIMIT 1;",
        env_file,
    ).strip()


def expected_schema():
    text = (ROOT / "api/src/config/config.ts").read_text()
    match = re.search(r'expectedDbVersion:\s*"([0-9]+\.[0-9]+\.[0-9]+)"', text)
    if not match:
        fail("Could not determine the API's required schema version.")
    return match.group(1)


def storage_address(project, env):
    raw = compose(
        project, env, ["port", "storage", "4443"], capture_output=True, text=True
    ).stdout.strip()
    port = int(raw.rsplit(":", 1)[1])
    return f"http://127.0.0.1:{port}"


def request(url, data=None, content_type="application/json"):
    req = Request(
        url,
        data=data,
        headers={"Content-Type": content_type},
        method="POST" if data is not None else "GET",
    )
    with urlopen(req, timeout=30) as response:
        return response.read()


def wait_storage(address):
    for _ in range(60):
        try:
            request(address + "/storage/v1/b")
            return
        except (OSError, URLError):
            time.sleep(1)
    fail("Local object storage did not become ready.")


def initialize_audio(address, archive_path, tracks):
    files = {}
    if archive_path:
        with zipfile.ZipFile(archive_path) as archive:
            files = archive_files(archive)
            if set(files) != set(tracks):
                fail(
                    f"Seed mismatch: {len(set(tracks) - set(files))} tracks missing audio; {len(set(files) - set(tracks))} extra MP3s."
                )
    request(
        address + "/storage/v1/b?project=local", json.dumps({"name": BUCKET}).encode()
    )
    if not archive_path:
        return 0
    with zipfile.ZipFile(archive_path) as archive:
        files = archive_files(archive)
        for count, (name, track_id) in enumerate(tracks.items(), 1):
            with archive.open(files[name]) as stream:
                body = stream.read()
            key = quote(f"{track_id}.mp3", safe="")
            request(
                f"{address}/upload/storage/v1/b/{BUCKET}/o?uploadType=media&name={key}",
                body,
                "audio/mpeg",
            )
            if count % 250 == 0 or count == len(tracks):
                print(f"Copied {count}/{len(tracks)} tracks.", flush=True)
    return len(tracks)


def get_tracks(project, env):
    rows = db_query(
        project,
        env,
        "SELECT id, HEX(name) FROM tracks WHERE deleted_at IS NULL ORDER BY id;",
    )
    result = {}
    for row in rows.splitlines():
        track_id, encoded = row.split("\t")
        name = bytes.fromhex(encoded).decode("utf-8")
        if not track_id.isdigit() or name in result:
            fail("The migrated dataset contains duplicate or invalid track names.")
        result[name] = int(track_id)
    return result


def create(name, sql_path, audio_path, engine_id):
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,31}", name):
        fail(
            "Names must be 1–32 lowercase letters, numbers, hyphens or underscores, starting with a letter or number."
        )
    ensure_stopped()
    if any(item["name"] == name for item in inventory()):
        fail(f"Dataset '{name}' already exists. Nothing was overwritten.")
    sql = Path(sql_path).expanduser().resolve() if sql_path else None
    audio = Path(audio_path).expanduser().resolve() if audio_path else None
    if sql and (
        not sql.is_file() or not audio.is_file() or not zipfile.is_zipfile(audio)
    ):
        fail("Provide an existing SQL seed and MP3 ZIP archive.")
    if audio:
        with zipfile.ZipFile(audio) as archive:
            archive_files(archive)
    dataset_id = str(uuid.uuid4())
    item = {
        "id": dataset_id,
        "name": name,
        "volumes": {
            "database": f"kevbot-{name}-{dataset_id[:8]}-db",
            "audio": f"kevbot-{name}-{dataset_id[:8]}-audio",
        },
    }
    credentials = {
        "status": "initializing",
        "db_password": secrets.token_hex(24),
        "jwt_secret": secrets.token_hex(24),
        "bot_key": secrets.token_hex(24),
        "dev_secret": secrets.token_hex(24),
    }
    if sql:
        credentials["seed_sql_sha256"] = sha256(sql)
        credentials["seed_audio_sha256"] = sha256(audio)
    write_private(credentials_file(dataset_id), credentials)
    for role, volume in item["volumes"].items():
        labels = {
            LABEL: "true",
            "io.kevbot.name": name,
            "io.kevbot.id": dataset_id,
            "io.kevbot.role": role,
        }
        command = ["docker", "volume", "create"]
        for key, value in labels.items():
            command += ["--label", f"{key}={value}"]
        run(command + [volume], stdout=subprocess.DEVNULL)
    (ROOT / "tmp").mkdir(exist_ok=True)
    project = f"kevbot-init-{dataset_id[:8]}"
    with tempfile.TemporaryDirectory(prefix="dataset-", dir=ROOT / "tmp") as scratch:
        stage = Path(scratch)
        shutil.copytree(ROOT / "db/migration/baseline", stage / "baseline")
        shutil.copytree(ROOT / "db/migration/migrations", stage / "migrations")
        if sql:
            shutil.copyfile(sql, stage / "1.2.0__seed__local.sql")
            (stage / "1.2.0__seed__local.sql").chmod(0o600)
        env = env_for(item, credentials, stage)
        try:
            compose(project, env, ["up", "-d", "db", "storage"])
            wait_mysql(project, env)
            address = storage_address(project, env)
            wait_storage(address)
            print("Applying local database migrations...", flush=True)
            compose(
                project,
                env,
                [
                    "run",
                    "--rm",
                    "--build",
                    "migration",
                    "migrate",
                    "/app/migration",
                    "--version",
                    expected_schema(),
                ],
            )
            current = schema_version(project, env)
            if current != expected_schema():
                fail(
                    f"Migrated schema {current} does not match the API requirement {expected_schema()}."
                )
            tracks = get_tracks(project, env)
            credentials["track_count"] = initialize_audio(address, audio, tracks)
            credentials["schema_version"] = current
            credentials["status"] = "ready"
            write_private(credentials_file(dataset_id), credentials)
        finally:
            # This removes only the temporary containers and network, never named volumes.
            subprocess.run(
                [
                    "docker",
                    "compose",
                    "-p",
                    project,
                    "--env-file",
                    str(ROOT / ".env.local-stack.example"),
                    "-f",
                    str(COMPOSE_FILE),
                    "down",
                ],
                cwd=ROOT,
                env=env,
                check=False,
                stdout=subprocess.DEVNULL,
            )
    select(item, engine_id)
    print(
        f"Created dataset '{name}' with {credentials['track_count']} tracks. Run 'just up'."
    )


def ensure_volumes_available(item, allowed_project=None):
    for volume in item["volumes"].values():
        ids = output(["docker", "ps", "-aq", "--filter", f"volume={volume}"])
        if not ids:
            continue
        containers = json.loads(output(["docker", "inspect", *ids.splitlines()]))
        for container in containers:
            labels = container.get("Config", {}).get("Labels") or {}
            owner = labels.get("com.docker.compose.project.working_dir")
            if (
                not allowed_project
                or labels.get("com.docker.compose.project") != allowed_project
                or not owner
                or Path(owner).resolve() != ROOT.resolve()
            ):
                fail(
                    "Dataset volumes are attached to another container. Stop and remove that stack first."
                )


def runtime_environment(item, env_file=None):
    credentials = require_complete(item)
    env = env_for(item, credentials, ROOT / "db/migration")
    if env_file:
        env_file = Path(env_file).expanduser()
        if not env_file.is_absolute():
            env_file = ROOT / env_file
        if not env_file.is_file():
            fail("Env file not found. Pass an existing path to just up.")
        # Compose resolves quoting, interpolation, and shell precedence. Capture its
        # environment privately: it may contain OAuth and dataset credentials.
        resolved = compose(
            RUNTIME,
            env,
            ["config", "--environment"],
            env_file,
            capture_output=True,
            text=True,
        ).stdout
        values = dict(
            line.split("=", 1) for line in resolved.splitlines() if "=" in line
        )
        for setting, target in (
            ("KEVBOT_FRONTEND_PORT", "DATASET_FRONTEND_PORT"),
            ("KEVBOT_API_PORT", "DATASET_API_PORT"),
        ):
            if values.get(setting):
                env[target] = values[setting]
    return env, env_file


def verify_owner(item):
    running = running_runtime()
    for container in running:
        labels = container.get("Config", {}).get("Labels") or {}
        owner = labels.get("com.docker.compose.project.working_dir")
        dataset_id = labels.get("io.kevbot.dataset-id")
        if owner and Path(owner).resolve() != ROOT.resolve():
            fail(
                f"The development stack is already running from worktree {owner}. Stop it there first."
            )
        if dataset_id and dataset_id != item["id"]:
            fail(
                "The development stack is using a different dataset. Stop it before switching."
            )


def up(item, env_file):
    env, env_file = runtime_environment(item, env_file)
    verify_owner(item)
    ensure_volumes_available(item, RUNTIME)
    already_running = bool(running_runtime())
    if not already_running:
        ports = [
            env[key]
            for key in (
                "DATASET_FRONTEND_PORT",
                "DATASET_API_PORT",
            )
        ]
        if len(set(ports)) != len(ports):
            fail("Frontend and API ports must be distinct.")
        for key in ("DATASET_FRONTEND_PORT", "DATASET_API_PORT"):
            try:
                port = int(env[key])
                if not 1 <= port <= 65535:
                    raise ValueError("invalid port")
                with socket.socket() as probe:
                    probe.bind(("127.0.0.1", port))
            except (OSError, ValueError, OverflowError):
                fail(
                    f"Local port {env[key]} is unavailable. Stop the other service before starting this stack."
                )
    compose(RUNTIME, env, ["up", "-d", "db", "storage"], env_file)
    wait_mysql(RUNTIME, env, env_file)
    version = schema_version(RUNTIME, env, env_file)
    expected = expected_schema()
    if version != expected:
        if not already_running:
            compose(RUNTIME, env, ["stop", "db", "storage"], env_file)
        try:
            newer = tuple(map(int, version.split("."))) > tuple(
                map(int, expected.split("."))
            )
        except ValueError:
            newer = True
        guidance = (
            "Use a compatible newer worktree or a different dataset."
            if newer
            else "Run 'just dataset migrate' deliberately or use a compatible dataset."
        )
        fail(
            f"Dataset schema is {version}; this worktree requires {expected}. {guidance}"
        )
    compose(RUNTIME, env, ["up", "-d", "--remove-orphans", "api", "frontend"], env_file)
    print(
        f"Dataset '{item['name']}' started. Local login: http://localhost:{env['DATASET_FRONTEND_PORT']}/login"
    )


def migrate(item):
    ensure_stopped()
    ensure_volumes_available(item)
    env, _ = runtime_environment(item)
    project = f"kevbot-migrate-{item['id'][:8]}"
    try:
        compose(project, env, ["up", "-d", "db"])
        wait_mysql(project, env)
        before = schema_version(project, env)
        try:
            newer = tuple(map(int, before.split("."))) > tuple(
                map(int, expected_schema().split("."))
            )
        except ValueError:
            newer = True
        if newer:
            fail(
                "This dataset is newer than the selected worktree; downgrades are not supported."
            )
        print(
            f"Migrating dataset '{item['name']}': {before} to {expected_schema()}.",
            flush=True,
        )
        compose(
            project,
            env,
            [
                "run",
                "--rm",
                "--build",
                "migration",
                "migrate",
                "/app/migration",
                "--version",
                expected_schema(),
            ],
        )
        after = schema_version(project, env)
        credentials = load_credentials(item["id"])
        credentials["schema_version"] = after
        write_private(credentials_file(item["id"]), credentials)
    finally:
        subprocess.run(
            [
                "docker",
                "compose",
                "-p",
                project,
                "--env-file",
                str(ROOT / ".env.local-stack.example"),
                "-f",
                str(COMPOSE_FILE),
                "down",
            ],
            cwd=ROOT,
            env=env,
            check=False,
            stdout=subprocess.DEVNULL,
        )


def delete(item, yes):
    for volume in item["volumes"].values():
        containers = output(["docker", "ps", "-aq", "--filter", f"volume={volume}"])
        if containers:
            fail(
                "Dataset volumes are attached to containers. Stop and remove the stack before deleting."
            )
    if not yes:
        if not sys.stdin.isatty():
            fail("Deletion requires an interactive confirmation or --yes.")
        if (
            input(
                f"Delete dataset '{item['name']}' and its database and audio volumes? Type its name: "
            )
            != item["name"]
        ):
            fail("Deletion cancelled.")
    for volume in item["volumes"].values():
        run(["docker", "volume", "rm", volume])
    credentials_file(item["id"]).unlink(missing_ok=True)
    print(f"Deleted dataset '{item['name']}'.")


def main():
    parser = argparse.ArgumentParser(
        description="Manage local KevBot datasets on the active Docker engine."
    )
    subs = parser.add_subparsers(dest="command", required=True)
    create_parser = subs.add_parser("create")
    create_parser.add_argument("name")
    modes = create_parser.add_mutually_exclusive_group(required=True)
    modes.add_argument("--empty", action="store_true")
    modes.add_argument("--seed", nargs=2, metavar=("SQL", "ZIP"))
    modes.add_argument("--gcs", metavar="SEED_URI")
    seed_list = subs.add_parser("seeds")
    seed_list.add_argument("bucket")
    seed_publish = subs.add_parser("publish-seed")
    seed_publish.add_argument("bucket")
    seed_publish.add_argument("name")
    seed_publish.add_argument("sql")
    seed_publish.add_argument("zip")
    subs.add_parser("list")
    use_parser = subs.add_parser("use")
    use_parser.add_argument("name")
    delete_parser = subs.add_parser("delete")
    delete_parser.add_argument("name")
    delete_parser.add_argument("--yes", action="store_true")
    subs.add_parser("migrate")
    up_parser = subs.add_parser("up")
    up_parser.add_argument("--env-file", default=".env.local-stack.example")
    for command in ("down", "status", "logs"):
        subs.add_parser(command)
    if len(sys.argv) == 1 or sys.argv[1:] == ["--help"]:
        print("""Usage: just dataset <command> [arguments]

  create <name> --empty           Create an empty dataset
  create <name> --seed <sql> <zip>  Create a dataset from v1 seed files
  create <name> --gcs <seed-uri>  Create a dataset from a GCS seed
  seeds <bucket-uri>              List published GCS seeds
  publish-seed <bucket-uri> <name> <sql> <zip>  Publish a v1 seed
  list                            List datasets in this Docker context
  use <name>                      Select a dataset for this worktree
  migrate                         Explicitly migrate the selected dataset
  delete <name> [--yes]           Delete a stopped dataset and both volumes

Use 'just up', 'just down', 'just status', and 'just logs' for the selected dataset.""")
        return
    args = parser.parse_args()
    if args.command == "seeds":
        list_seeds(args.bucket)
        return
    if args.command == "publish-seed":
        publish_seed(args.bucket, args.name, args.sql, args.zip)
        return
    engine_id, context = local_engine()
    print(f"Docker context: {context}", flush=True)
    if args.command == "logs":
        with locked():
            item = read_selection(engine_id)
            verify_owner(item)
            env, _ = runtime_environment(item)
        compose(RUNTIME, env, ["logs", "--follow"])
        return
    with locked():
        if args.command == "create":
            if args.gcs:
                with tempfile.TemporaryDirectory(
                    prefix="kevbot-download-"
                ) as directory:
                    sql, audio = download_seed(args.gcs, directory)
                    create(args.name, sql, audio, engine_id)
            else:
                create(args.name, *(args.seed or (None, None)), engine_id)
        elif args.command == "list":
            try:
                selected = json.loads(selection_path().read_text())
            except (OSError, ValueError):
                selected = {}
            for item in sorted(inventory(), key=lambda value: value["name"]):
                marker = (
                    "*"
                    if selected.get("id") == item["id"]
                    and selected.get("engine_id") == engine_id
                    else " "
                )
                if set(item["volumes"]) != {"database", "audio"}:
                    status = " (missing volume)"
                else:
                    try:
                        info = json.loads(credentials_file(item["id"]).read_text())
                        status = (
                            "" if info.get("status") == "ready" else " (incomplete)"
                        )
                    except (OSError, ValueError):
                        status = " (credentials unavailable)"
                print(f"{marker} {item['name']}{status}")
        elif args.command == "use":
            ensure_stopped()
            select(find_dataset(args.name), engine_id)
        elif args.command == "delete":
            delete(find_dataset(args.name), args.yes)
        else:
            item = read_selection(engine_id)
            if args.command == "migrate":
                migrate(item)
            elif args.command == "up":
                up(item, args.env_file)
            else:
                verify_owner(item)
                env, _ = runtime_environment(item)
                compose(
                    RUNTIME,
                    env,
                    {"down": ["down"], "status": ["ps"], "logs": ["logs", "--follow"]}[
                        args.command
                    ],
                )
                if args.command == "status":
                    print(f"Selected dataset: {item['name']}")


if __name__ == "__main__":
    try:
        main()
    except SeedInputError as error:
        print(f"Dataset: {error}.", file=sys.stderr)
        raise SystemExit(1)
    except (
        OSError,
        ValueError,
        KeyError,
        subprocess.CalledProcessError,
        zipfile.BadZipFile,
        HTTPError,
    ) as error:
        print(
            f"Dataset: operation failed ({type(error).__name__}). Existing volumes were retained.",
            file=sys.stderr,
        )
        raise SystemExit(1)

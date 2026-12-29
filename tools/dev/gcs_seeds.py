"""Publish and retrieve immutable v1 seed bundles in a private GCS bucket."""

import json
from pathlib import Path
import re
import subprocess
import tempfile
import zipfile

from seed_inputs import SeedInputError, archive_files, sha256

BUCKET = re.compile(r"gs://[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]")
NAME = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")
HASH = re.compile(r"[a-f0-9]{64}")


def bucket_uri(uri):
    if not BUCKET.fullmatch(uri):
        raise SeedInputError("Use a bucket URI such as gs://my-private-seeds")
    return uri


def seed_uri(uri):
    parts = uri.split("/seeds/")
    if len(parts) != 2 or not NAME.fullmatch(parts[1]):
        raise SeedInputError(
            "Use a seed URI such as gs://my-private-seeds/seeds/snapshot"
        )
    bucket_uri(parts[0])
    return uri


def cloud(*args, capture=False):
    try:
        return subprocess.run(
            ["gcloud", "storage", *map(str, args)],
            check=True,
            text=True,
            stdout=subprocess.PIPE if capture else None,
        ).stdout
    except FileNotFoundError as error:
        raise SeedInputError("Install the Google Cloud CLI to use GCS seeds") from error
    except subprocess.CalledProcessError as error:
        raise SeedInputError(
            "GCS command failed; check the URI and gcloud credentials"
        ) from error


def list_seeds(bucket):
    bucket = bucket_uri(bucket)
    result = cloud("ls", "--recursive", f"{bucket}/", capture=True)
    prefix = f"{bucket}/seeds/"
    for line in sorted(result.splitlines()):
        if line.startswith(prefix) and line.endswith("/manifest.json"):
            uri = line[: -len("/manifest.json")]
            seed_uri(uri)
            print(uri)


def validate_manifest(raw):
    try:
        manifest = json.loads(raw)
        if manifest.get("format") != "kevbot-v1-seed-1":
            raise ValueError()
        checksums = manifest["sha256"]
        if set(checksums) != {"database.sql", "audio.zip"}:
            raise ValueError()
        if not all(
            isinstance(value, str) and HASH.fullmatch(value)
            for value in checksums.values()
        ):
            raise ValueError()
        return checksums
    except (ValueError, TypeError, KeyError, AttributeError) as error:
        raise SeedInputError("Invalid seed manifest") from error


def publish_seed(bucket, name, sql_path, zip_path):
    bucket_uri(bucket)
    if not NAME.fullmatch(name):
        raise SeedInputError(
            "Seed names must contain lowercase letters, numbers, hyphens or underscores"
        )
    sql = Path(sql_path).expanduser().resolve()
    audio = Path(zip_path).expanduser().resolve()
    if not sql.is_file() or not audio.is_file() or not zipfile.is_zipfile(audio):
        raise SeedInputError("Provide an existing SQL dump and MP3 ZIP archive")
    with zipfile.ZipFile(audio) as archive:
        archive_files(archive)
    manifest = {
        "format": "kevbot-v1-seed-1",
        "sha256": {"database.sql": sha256(sql), "audio.zip": sha256(audio)},
    }
    target = f"{bucket}/seeds/{name}"
    with tempfile.TemporaryDirectory(prefix="kevbot-seed-") as directory:
        manifest_path = Path(directory) / "manifest.json"
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
        cloud("cp", "--if-generation-match=0", sql, f"{target}/database.sql")
        cloud("cp", "--if-generation-match=0", audio, f"{target}/audio.zip")
        cloud("cp", "--if-generation-match=0", manifest_path, f"{target}/manifest.json")
    print(f"Published {target}")


def download_seed(uri, directory):
    seed_uri(uri)
    checksums = validate_manifest(cloud("cat", f"{uri}/manifest.json", capture=True))
    paths = []
    for filename in ("database.sql", "audio.zip"):
        path = Path(directory) / filename
        cloud("cp", f"{uri}/{filename}", path)
        if sha256(path) != checksums[filename]:
            raise SeedInputError(f"Checksum mismatch for {filename}")
        paths.append(path)
    return paths

"""Inspect a v1 MP3 archive without extracting untrusted paths."""

import hashlib
from pathlib import PurePosixPath


class SeedInputError(ValueError):
    pass


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def archive_files(archive):
    files = {}
    for entry in archive.infolist():
        if entry.is_dir():
            continue
        name = PurePosixPath(entry.filename)
        if name.is_absolute() or ".." in name.parts or "\\" in entry.filename:
            raise SeedInputError("The audio archive contains an unsafe path")
        if name.suffix.lower() != ".mp3":
            raise SeedInputError("The audio archive must contain MP3 files only")
        if entry.flag_bits & 1 or name.stem in files:
            raise SeedInputError(
                "The audio archive contains encrypted files or duplicate names"
            )
        files[name.stem] = entry
    if not files:
        raise SeedInputError("The audio archive contains no MP3 files")
    return files

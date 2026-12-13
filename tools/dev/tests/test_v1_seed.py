import contextlib
import importlib.util
import io
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0, str(Path(__file__).parents[1]))
spec = importlib.util.spec_from_file_location(
    "v1_seed", Path(__file__).parents[1] / "v1_seed.py"
)
seed = importlib.util.module_from_spec(spec)
spec.loader.exec_module(seed)


class SeedArchiveTests(unittest.TestCase):
    def archive(self, items):
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, "w") as archive:
            for name, data in items:
                archive.writestr(name, data)
        stream.seek(0)
        return zipfile.ZipFile(stream)

    def test_indexes_mp3s_without_extracting(self):
        with self.archive(
            [("bucket/first.mp3", b"one"), ("bucket/second.mp3", b"two")]
        ) as archive:
            self.assertEqual(set(seed.archive_files(archive)), {"first", "second"})

    def test_rejects_unsafe_or_duplicate_entries(self):
        for items in [
            [("../outside.mp3", b"x")],
            [("/absolute.mp3", b"x")],
            [("folder/clip.mp3", b"x"), ("other/clip.mp3", b"y")],
            [("bucket/not-audio.txt", b"x")],
        ]:
            with self.subTest(items=items), self.archive(items) as archive:
                with (
                    contextlib.redirect_stderr(io.StringIO()),
                    self.assertRaises(SystemExit),
                ):
                    seed.archive_files(archive)

    def test_existing_data_with_different_inputs_is_not_changed(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            state = root / "state"
            state.mkdir()
            (state / "manifest.json").write_text(
                '{"sql_sha256":"different","audio_sha256":"different"}'
            )
            sql = root / "seed.sql"
            sql.write_text("fixture")
            audio = root / "audio.zip"
            with zipfile.ZipFile(audio, "w") as archive:
                archive.writestr("bucket/clip.mp3", b"fixture")
            with (
                patch.object(seed, "STATE", state),
                patch.object(seed, "compose") as compose,
            ):
                with (
                    contextlib.redirect_stderr(io.StringIO()),
                    self.assertRaises(SystemExit),
                ):
                    seed.start(sql, audio)
                compose.assert_not_called()


if __name__ == "__main__":
    unittest.main()

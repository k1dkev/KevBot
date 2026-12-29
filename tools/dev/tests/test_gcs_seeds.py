import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0, str(Path(__file__).parents[1]))
spec = importlib.util.spec_from_file_location(
    "gcs_seeds", Path(__file__).parents[1] / "gcs_seeds.py"
)
gcs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gcs)


class GcsSeedsTest(unittest.TestCase):
    def test_publish_writes_manifest_last_and_never_overwrites(self):
        with tempfile.TemporaryDirectory() as directory:
            sql = Path(directory) / "dump.sql"
            archive = Path(directory) / "tracks.zip"
            sql.write_text("SELECT 1;")
            with zipfile.ZipFile(archive, "w") as output:
                output.writestr("track.mp3", b"audio")
            calls = []

            def cloud(*args, **kwargs):
                if args[-1].endswith("manifest.json"):
                    manifest = json.loads(Path(args[-2]).read_text())
                    self.assertEqual(
                        manifest["sha256"]["database.sql"], gcs.sha256(sql)
                    )
                calls.append(args)

            with patch.object(gcs, "cloud", side_effect=cloud):
                gcs.publish_seed("gs://private-seeds", "snapshot", sql, archive)
            self.assertEqual(
                [call[-1].split("/")[-1] for call in calls],
                ["database.sql", "audio.zip", "manifest.json"],
            )
            self.assertTrue(all(call[1] == "--if-generation-match=0" for call in calls))

    def test_rejects_unexpected_files_and_invalid_digests(self):
        for manifest in (
            {"format": "kevbot-v1-seed-1", "sha256": {"../../secret": "a" * 64}},
            {
                "format": "kevbot-v1-seed-1",
                "sha256": {"database.sql": "bad", "audio.zip": "a" * 64},
            },
        ):
            with self.assertRaises(gcs.SeedInputError):
                gcs.validate_manifest(json.dumps(manifest))

    def test_download_rejects_checksum_mismatch(self):
        manifest = {
            "format": "kevbot-v1-seed-1",
            "sha256": {"database.sql": "a" * 64, "audio.zip": "b" * 64},
        }

        def cloud(*args, **kwargs):
            if args[0] == "cat":
                return json.dumps(manifest)
            Path(args[-1]).write_text("different")

        with (
            tempfile.TemporaryDirectory() as directory,
            patch.object(gcs, "cloud", side_effect=cloud),
        ):
            with self.assertRaisesRegex(gcs.SeedInputError, "Checksum mismatch"):
                gcs.download_seed("gs://private-seeds/seeds/snapshot", directory)

    def test_seed_uri_rejects_paths_and_wildcards(self):
        for uri in (
            "gs://bucket/seeds/../test",
            "gs://bucket/seeds/a/b",
            "gs://bucket/seeds/*",
            "gs://bucket/test",
        ):
            with self.assertRaises(gcs.SeedInputError):
                gcs.seed_uri(uri)


if __name__ == "__main__":
    unittest.main()

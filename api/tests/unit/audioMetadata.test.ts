import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getTrackMetaData, loudnessNormalize, stripAudioMetadata } from "../../src/utils/audioUtils";
import { fixturePath } from "../utils";

test("normalized and retained-original audio omit source tags and attached artwork", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "kevbot-metadata-"));
  const input = path.join(directory, "tagged.mp3");
  const normalized = path.join(directory, "normalized.mp3");
  const original = path.join(directory, "original.mp3");
  const cover = path.join(directory, "cover.png");
  try {
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=red:s=64x64", "-frames:v", "1", "-y", cover]);
    execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      fixturePath("boysareback.mp3"),
      "-i",
      cover,
      "-map",
      "0:a:0",
      "-map",
      "1:v:0",
      "-c:a",
      "copy",
      "-c:v",
      "png",
      "-disposition:v",
      "attached_pic",
      "-metadata",
      "title=private-title",
      "-metadata",
      "artist=private-artist",
      "-y",
      input,
    ]);
    const before = await getTrackMetaData(input);
    expect(before.format.tags?.title).toBe("private-title");
    expect(before.streams.some((stream) => stream.codec_type === "video")).toBe(true);
    await loudnessNormalize(input, normalized);
    await stripAudioMetadata(input, original);
    for (const file of [normalized, original]) {
      const result = await getTrackMetaData(file);
      expect(result.streams.filter((stream) => stream.codec_type === "audio")).toHaveLength(1);
      expect(result.streams.some((stream) => stream.codec_type === "video")).toBe(false);
      expect(JSON.stringify(result.format.tags ?? {})).not.toMatch(/private-title|private-artist/);
    }
    expect((await getTrackMetaData(original)).streams.find((stream) => stream.codec_type === "audio")?.codec_name).toBe(
      "mp3",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 30000);

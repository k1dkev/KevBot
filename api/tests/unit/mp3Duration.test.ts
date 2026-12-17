import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ACCEPTABLE_DURATION_CHANGE_SECONDS } from "../../src/config/config";
import { normalizeAudioUpload } from "../../src/services/audioService";

it("normalizes a 44.1 kHz MP3 despite encoder padding", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "kevbot-duration-"));
  const input = path.join(directory, "input.mp3");
  const output = path.join(directory, "output.mp3");
  try {
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:sample_rate=44100:duration=1",
      "-y",
      input,
    ]);
    const config: Parameters<typeof normalizeAudioUpload>[0] = {
      supportedTrackExtensions: [".mp3"],
      maxTrackDurationInSeconds: 15,
      acceptableDurationChangeInSeconds: ACCEPTABLE_DURATION_CHANGE_SECONDS,
      acceptableIntegratedLoudnessBand: 2.5,
    };
    await expect(
      normalizeAudioUpload(config, { path: input, originalname: "input.mp3" }, output),
    ).resolves.toBeGreaterThan(0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 30000);

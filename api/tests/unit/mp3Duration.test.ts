import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { configFactory } from "../../src/config/config";
import { normalizeAudioUpload } from "../../src/services/audioService";

it("normalizes a 44.1 kHz MP3 despite encoder padding", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "kevbot-duration-"));
  const input = path.join(directory, "input.mp3");
  const output = path.join(directory, "output.mp3");
  const originalEnv = process.env;
  process.env = {
    PATH: originalEnv.PATH,
    NODE_ENV: "test",
    DB_CONNECTION_STRING: "mysql://user:password@localhost/test",
    GCP_API_ENDPOINT: "http://localhost:4443",
    GCP_TRACKS_BUCKET_NAME: "test",
    KEVBOT_API_ADDRESS: "localhost",
    KEVBOT_API_JWT_SECRET: "test",
    KEVBOT_API_PORT: "3000",
    BOT_AUTH_API_KEY: "test",
    DISCORD_OAUTH2_CLIENT_ID: "test",
    DISCORD_OAUTH2_CLIENT_SECRET: "test",
    DISCORD_OAUTH2_REDIRECT_URI: "http://localhost/callback",
  };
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
    const config = configFactory().config;
    await expect(
      normalizeAudioUpload(config, { path: input, originalname: "input.mp3" }, output),
    ).resolves.toBeGreaterThan(0);
  } finally {
    process.env = originalEnv;
    rmSync(directory, { recursive: true, force: true });
  }
}, 30000);

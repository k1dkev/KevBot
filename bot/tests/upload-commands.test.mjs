import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiClientError } from "../dist/api-client.js";
import { commandRegistry } from "../dist/commands.js";
import { AttachmentError, downloadDiscordAttachment, uploadTrack } from "../dist/upload-commands.js";
import { actorId } from "./helpers.mjs";

const uploadArgs = (tokens = []) => commandRegistry.get("upload").validate(tokens);
const attachment = (name = "sample.mp3", url = "https://cdn.discordapp.com/attachments/1/sample", size = 3) => ({
  name,
  url,
  size,
});
const track = { id: 19, name: "sample", duration: 2.75 };

function context({ tokens = [], attachments = [], request = async () => undefined } = {}) {
  return {
    args: uploadArgs(tokens),
    authorDiscordId: actorId,
    attachments,
    api: { request },
  };
}

test("upload validates the first MP3 attachment, its name, and size before API or network access", async () => {
  let apiCalls = 0;
  let downloads = 0;
  const request = async () => {
    apiCalls++;
    return [];
  };
  const fetcher = async () => {
    downloads++;
    return new Response("audio");
  };

  assert.equal(await uploadTrack(context({ request }), fetcher), "Attach an MP3 file to upload.");
  for (const [file, expected] of [
    [attachment("sample.wav"), /Attach an MP3/],
    [attachment("Invalid Name.mp3"), /Attach an MP3/],
    [attachment("sample.mp3", undefined, 0), /empty or invalid/],
    [attachment("sample.mp3", undefined, 3_000_001), /3 MB upload limit/],
  ]) {
    assert.match(await uploadTrack(context({ attachments: [file], request }), fetcher), expected);
  }
  assert.equal(apiCalls, 0);
  assert.equal(downloads, 0);
});

test("uploads the first attachment without modifying playlists", async () => {
  const bytes = Uint8Array.from([0, 1, 2, 127, 255]);
  const calls = [];
  const response = await uploadTrack(
    context({
      attachments: [attachment("sample.mp3", undefined, bytes.length), attachment("ignored.mp3")],
      request: async (actor, path, options) => {
        calls.push({ actor, path, options });
        return track;
      },
    }),
    async () => new Response(bytes),
  );
  assert.match(response, /Uploaded clip 'sample'/);
  assert.match(response, /playlist!add <playlist> sample/);
  assert.deepEqual(
    calls.map(({ path }) => path),
    ["/v1/tracks"],
  );
  assert.equal(calls[0].actor, actorId);
  assert.equal(calls[0].options.formData.get("name"), "sample");
  assert.deepEqual(new Uint8Array(await calls[0].options.formData.get("file").arrayBuffer()), bytes);
});

test("explicit upload name overrides the filename without modifying playlists", async () => {
  const calls = [];
  const response = await uploadTrack(
    context({
      tokens: ["name", "airhorn"],
      attachments: [attachment("Messy Filename.mp3")],
      request: async (_actor, path, options) => {
        calls.push({ path, options });
        return { ...track, name: "airhorn" };
      },
    }),
    async () => new Response("audio"),
  );
  assert.match(response, /Uploaded clip 'airhorn'/);
  assert.equal(calls[0].options.formData.get("name"), "airhorn");
  assert.equal(calls[0].options.formData.get("file").name, "airhorn.mp3");
  assert.deepEqual(
    calls.map(({ path }) => path),
    ["/v1/tracks"],
  );
  assert.throws(() => uploadArgs(["favorites"]));
  assert.throws(() => uploadArgs(["name", "invalid-name"]));
  assert.throws(() => uploadArgs(["name"]));
});

test("Discord attachment download rejects non-CDN URLs, redirects, and streamed size overruns", async () => {
  let fetches = 0;
  await assert.rejects(
    downloadDiscordAttachment(attachment("sample.mp3", "https://evil.example/audio"), async () => {
      fetches++;
      return new Response("audio");
    }),
    (error) => error instanceof AttachmentError && error.reason === "invalid",
  );
  await assert.rejects(
    downloadDiscordAttachment(attachment("sample.mp3", "https://cdn.discordapp.com:8443/audio"), async () => {
      fetches++;
      return new Response("audio");
    }),
    (error) => error instanceof AttachmentError && error.reason === "invalid",
  );
  assert.equal(fetches, 0);

  await assert.rejects(
    downloadDiscordAttachment(
      attachment(),
      async () => new Response("", { status: 302, headers: { Location: "https://evil.example" } }),
    ),
    (error) => error instanceof AttachmentError && error.reason === "download_failed",
  );

  await assert.rejects(
    downloadDiscordAttachment(attachment("sample.mp3", undefined, 3), async () => new Response(new Uint8Array(4)), 3),
    (error) => error instanceof AttachmentError && error.reason === "too_large",
  );
});

test("API duplicate, invalid-audio, and upload-size responses give safe actionable feedback", async (t) => {
  for (const [status, expected] of [
    [409, /already exists/],
    [400, /valid MP3 shorter than 15 seconds/],
    [413, /API upload limit/],
  ]) {
    await t.test(String(status), async () => {
      const response = await uploadTrack(
        context({
          attachments: [attachment()],
          request: async () => {
            throw new ApiClientError("invalid", status);
          },
        }),
        async () => new Response(Uint8Array.from([1, 2, 3])),
      );
      assert.match(response, expected);
      assert.doesNotMatch(response, /remote|secret|token/i);
    });
  }
});

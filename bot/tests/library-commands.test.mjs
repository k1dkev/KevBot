import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiClientError } from "../dist/api-client.js";
import { commandRegistry } from "../dist/commands.js";
import { actorId } from "./helpers.mjs";

function run(name, tokens, request) {
  const command = commandRegistry.get("playlist");
  const actions = { newplaylist: "new", delplaylist: "delete", addtoplaylist: "add", delfromplaylist: "remove" };
  tokens = [actions[name], ...tokens];
  assert.ok(command?.execute, `${name} should be implemented`);
  return command.execute({
    prefix: "kb",
    args: command.validate(tokens),
    authorDiscordId: actorId,
    guildId: null,
    api: { request },
  });
}

const playlist = (id, name) => ({ id, name, user_id: 12, created_at: "2026-01-01T00:00:00.000Z", deleted_at: null });
const trackResult = (id, name) => ({ type: "track", id, name });

test("newplaylist creates through the actor API and turns an existing-name conflict into clear feedback", async () => {
  const calls = [];
  const response = await run("newplaylist", ["samples"], async (actor, path, options) => {
    calls.push({ actor, path, options });
    return playlist(31, "samples");
  });
  assert.equal(response, "Created playlist 'samples'.");
  assert.equal(calls[0].actor, actorId);
  assert.equal(calls[0].path, "/v1/playlists");
  assert.equal(calls[0].options.method, "POST");
  assert.deepEqual(calls[0].options.json, { name: "samples" });

  const conflict = await run("newplaylist", ["samples"], async () => {
    throw new ApiClientError("invalid", 409);
  });
  assert.equal(conflict, "Playlist 'samples' already exists.");
});

test("delplaylist only attempts deletion for an exact active name and explains the empty-only rule", async () => {
  const calls = [];
  const response = await run("delplaylist", ["samples"], async (_actor, path, options) => {
    calls.push({ path, options });
    if (path === "/v1/playlists") return [playlist(31, "samples"), playlist(32, "samples-extra")];
    throw new ApiClientError("invalid", 409);
  });
  assert.equal(
    response,
    "Playlist 'samples' contains tracks. To delete it, use kbplaylist!delete samples --confirm. Tracks will be preserved.",
  );
  assert.deepEqual(
    calls.map((call) => call.path),
    ["/v1/playlists", "/v1/playlists/31"],
  );
  assert.equal(calls[1].options.method, "DELETE");

  const missingCalls = [];
  const missing = await run("delplaylist", ["absent"], async (_actor, path) => {
    missingCalls.push(path);
    return [];
  });
  assert.equal(missing, "Playlist 'absent' was not found.");
  assert.deepEqual(missingCalls, ["/v1/playlists"]);
});

test("addtoplaylist resolves exact track names, deduplicates inputs and reports partial/missing outcomes", async () => {
  const calls = [];
  const response = await run(
    "addtoplaylist",
    ["samples", "clip1", "clip2", "missing", "clip1"],
    async (actor, path, options) => {
      calls.push({ actor, path, options });
      if (path === "/v1/playlists") return [playlist(31, "samples")];
      if (path === "/v1/search") {
        const name = options.query.q;
        return { data: name === "missing" ? [] : [trackResult(name === "clip1" ? 41 : 42, name)] };
      }
      return { playlist_id: 31, added_track_ids: [41] };
    },
  );
  assert.match(response, /Added to 'samples': clip1\./);
  assert.match(response, /Already in 'samples': clip2\./);
  assert.match(response, /Not found: missing\./);
  assert.equal(calls.filter((call) => call.path === "/v1/search").length, 3);
  assert.deepEqual(calls.at(-1).options.json, { track_ids: [41, 42] });
  assert.ok(calls.every((call) => call.actor === actorId));
});

test("delfromplaylist reports removals and clips that were not playlist members", async () => {
  const response = await run("delfromplaylist", ["samples", "clip1", "clip2"], async (_actor, path, options) => {
    if (path === "/v1/playlists") return [playlist(31, "samples")];
    if (path === "/v1/search") return { data: [trackResult(options.query.q === "clip1" ? 41 : 42, options.query.q)] };
    return { deleted_track_ids: [41], not_in_playlist_track_ids: [42] };
  });
  assert.equal(response, "Removed from 'samples': clip1.\nNot in 'samples': clip2.");
});

test("playlist list and confirmed deletion", async () => {
  const command = commandRegistry.get("playlist");
  const list = await command.execute({
    args: { tokens: ["list"] },
    authorDiscordId: actorId,
    api: { request: async () => [playlist(31, "samples")] },
  });
  assert.match(list, /samples/);
  const calls = [];
  const result = await command.execute({
    prefix: "",
    args: { tokens: ["delete", "samples", "--confirm"] },
    authorDiscordId: actorId,
    api: {
      request: async (_actor, path, options) => {
        calls.push({ path, options });
        return path === "/v1/playlists" ? [playlist(31, "samples")] : playlist(31, "samples");
      },
    },
  });
  assert.match(result, /Tracks are preserved/);
  assert.deepEqual(calls[1].options.query, {});
  assert.equal(commandRegistry.has("addplayliststo"), false);
});

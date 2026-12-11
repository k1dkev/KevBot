import assert from "node:assert/strict";
import { test } from "node:test";
import { commandRegistry } from "../dist/commands.js";
import { actorId } from "./helpers.mjs";

const playlist = (id, name) => ({ id, name, deleted_at: null });
const track = (id, name, extra = {}) => ({
  id,
  name,
  playable: true,
  unavailable_reason: null,
  deleted_at: null,
  ...extra,
});
const pagination = (total, limit, offset) => ({
  total,
  limit,
  offset,
  hasNext: offset + limit < total,
  hasPrev: offset > 0,
});

function run(tokens, request) {
  const command = commandRegistry.get("list");
  return command.execute({
    args: command.validate(tokens),
    authorDiscordId: actorId,
    api: { request },
  });
}

test("large lists fetch one page and allow browsing another", async () => {
  const calls = [];
  const request = async (_actor, _path, options) => {
    calls.push(options.query);
    const { offset, limit } = options.query;
    return {
      kind: "tracks",
      data: Array.from({ length: 25 }, (_, i) => track(offset + i + 1, `track${offset + i + 1}`)),
      pagination: pagination(2000, limit, offset),
    };
  };
  const first = await run([], request);
  const second = await run(["--page", "2"], request);
  assert.deepEqual(
    calls.map(({ limit, offset }) => ({ limit, offset })),
    [
      { limit: 25, offset: 0 },
      { limit: 25, offset: 25 },
    ],
  );
  assert.match(first, /page 1 of 80/);
  assert.match(first, /^```\n/);
  assert.match(first, /\| Track\s+\| Direct plays \|/);
  assert.match(first, /\| T\s+\|/);
  assert.match(first, /--page <number>/);
  assert.match(second, /\| track26\s+\|/);
  assert.match(second, /page 2 of 80/);
});

test("playlist names resolve exactly to playlist IDs; special-looking names remain ordinary playlists", async () => {
  const calls = [];
  const response = await run(["playlist", "allcats"], async (_actor, path, options) => {
    calls.push({ path, options });
    if (path === "/v1/playlists") return [playlist(44, "allcats"), playlist(45, "allcats-extra")];
    return {
      kind: "tracks",
      data: [track(7, "sample")],
      pagination: pagination(1, 100, 0),
    };
  });
  assert.equal(calls[0].path, "/v1/playlists");
  assert.deepEqual(calls[0].options.query, { name: "allcats" });
  assert.deepEqual(calls[1].options.query, {
    source: "playlist",
    playlist_id: 44,
    limit: 25,
    offset: 0,
  });
  assert.match(response, /playlist 'allcats' \(1; page 1 of 1\)/);
  assert.match(response, /sample/);
});

test("ranked lists use the accepted default length and disclose when more results exist", async () => {
  let query;
  const response = await run(["mostplayed"], async (_actor, _path, options) => {
    query = options.query;
    return {
      kind: "tracks",
      data: [track(4, "popular", { ordinary_play_count: 17 })],
      pagination: pagination(90, 25, 0),
    };
  });
  assert.deepEqual(query, { source: "most_played", playlist_id: undefined, limit: 25, offset: 0 });
  assert.match(response, /most played \(90; page 1 of 4\)/);
  assert.match(response, /\| popular\s+\| 17\s+\|/);
});

test("play history preserves repeated events, timestamps, types, and unavailable references", async () => {
  const response = await run(["playhistory", "--limit", "25"], async () => ({
    kind: "play_events",
    data: [
      {
        event_id: 8,
        track_id: 12,
        played_at: "2026-06-02T09:30:00.000Z",
        play_type: 1,
        name: "repeat",
        playable: true,
        unavailable_reason: null,
      },
      {
        event_id: 7,
        track_id: 12,
        played_at: "2026-06-02T09:20:00.000Z",
        play_type: 5,
        name: "repeat",
        playable: false,
        unavailable_reason: "deleted_track",
      },
      {
        event_id: 6,
        track_id: 13,
        played_at: "2026-06-02T09:10:00.000Z",
        play_type: 0,
        name: null,
        playable: false,
        unavailable_reason: "missing_track",
      },
    ],
    pagination: pagination(3, 25, 0),
  }));
  assert.match(response, /play history \(3; page 1 of 1\)/);
  assert.match(response, /repeat\s+\| 2026-06-02 09:30\s+\| random/);
  assert.match(response, /repeat \[deleted\]\s+\| 2026-06-02 09:20\s+\| playlist greeting/);
  assert.match(response, /#13 \[missing\]/);
  assert.equal((response.match(/\| repeat/g) ?? []).length, 2);
});

test("upload history labels deleted uploads while keeping the recorded upload timestamp", async () => {
  const response = await run(["uploadhistory"], async () => ({
    kind: "tracks",
    data: [
      track(3, "gone", { playable: false, unavailable_reason: "deleted_track", created_at: "2026-06-03T01:02:00Z" }),
    ],
    pagination: pagination(1, 25, 0),
  }));
  assert.match(response, /upload history \(1; page 1 of 1\)/);
  assert.match(response, /gone \[deleted\]\s+\| 2026-06-03 01:02/);
});

test("missing playlist and empty source return clear non-success feedback", async () => {
  const missing = await run(["playlist", "absent"], async () => []);
  assert.equal(missing, "Playlist 'absent' was not found.");
  const empty = await run([], async () => ({ kind: "tracks", data: [], pagination: pagination(0, 100, 0) }));
  assert.equal(empty, "No entries in all tracks (0).");
});

test("out-of-range pages explain the available range", async () => {
  const response = await run(["--page", "5"], async (_actor, _path, options) => ({
    kind: "tracks",
    data: [],
    pagination: pagination(26, options.query.limit, options.query.offset),
  }));
  assert.match(response, /out of range.*2 pages/);
});

test("list playlists uses the same playlist list operation", async () => {
  const response = await run(["playlists"], async (_actor, path) => {
    assert.equal(path, "/v1/playlists");
    return [playlist(1, "memes")];
  });
  assert.match(response, /^```\nPlaylists/);
  assert.match(response, /\| M\s+\|/);
  assert.match(response, /memes/);
});

test("list flags select page and page size, and reject malformed or ambiguous input", async () => {
  const calls = [];
  const request = async (_actor, _path, options) => {
    calls.push(options.query);
    return {
      kind: "tracks",
      data: [track(11, "clip")],
      pagination: pagination(50, options.query.limit, options.query.offset),
    };
  };
  await run(["mostplayed", "--limit", "10", "--page", "2"], request);
  assert.equal(calls[0].limit, 10);
  assert.equal(calls[0].offset, 10);
  const validate = commandRegistry.get("list").validate;
  for (const tokens of [
    ["--page"],
    ["--page", "0"],
    ["--limit", "101"],
    ["--page", "2", "--page", "3"],
    ["--unknown", "2"],
    ["mostplayed", "25"],
    ["playlists", "--page", "2"],
  ]) {
    assert.throws(() => validate(tokens));
  }
  assert.equal(validate(["--page", "2", "playlist", "memes", "--limit", "10"]).limit, 10);
});

test("table labels alphabetical groups and sanitizes formatting characters", async () => {
  const response = await run([], async () => ({
    kind: "tracks",
    data: [
      track(1, "admin", { ordinary_play_count: 42 }),
      track(2, "apple", { ordinary_play_count: 8 }),
      track(3, "bacon", { ordinary_play_count: 1 }),
      track(4, "bad|```\nname"),
    ],
    pagination: pagination(4, 25, 0),
  }));
  assert.match(response, /\| A\s+\|/);
  assert.match(response, /\| B\s+\|/);
  assert.match(response, /\| A {40}\|\n\+[-+]+\+\n\| admin/);
  assert.match(response, /\+[-+]+\+\n\| B {40}\|\n\+[-+]+\+\n\| bacon/);
  assert.match(response, /\| admin\s+\| 42\s+\|/);
  assert.doesNotMatch(response.slice(4, -4), /```/);
  assert.match(response, /bad\s+name/);
});

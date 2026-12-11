import assert from "node:assert/strict";
import { test } from "node:test";
import { legacyHint } from "../dist/legacy-hints.js";
import { Dispatcher } from "../dist/dispatcher.js";
import { PrivateReplies } from "../dist/replies.js";
import { config, logs, message } from "./helpers.mjs";

test("legacy hints use configured prefix and postfix and do not claim multi-playlist support", () => {
  assert.match(legacyHint("setgreeting", ["hello"], "", "2"), /greeting2!set <name> \[--track\|--playlist\]/);
  assert.match(legacyHint("newcategory", ["mix"], "", "2"), /playlist2!new <playlist>/);
  assert.match(legacyHint("addcatsto", ["clip", "one", "two"], "kb", ""), /one playlist at a time/);
  assert.equal(legacyHint("upload", ["name", "clip"], "", ""), undefined);
  assert.match(legacyHint("upload", ["mix"], "", ""), /No changes were made/);
  assert.equal(legacyHint("playlist", ["new", "mix"], "", ""), undefined);
});

test("legacy commands return a hint without calling API", async () => {
  const cfg = config();
  const { log } = logs();
  const replies = new PrivateReplies(cfg, log);
  const api = {
    request() {
      throw new Error("must not call API");
    },
  };
  const dispatcher = new Dispatcher(cfg, api, replies, log);
  const event = message("kbnewcategory!mix");
  await dispatcher.handle(event.event);
  assert.match(event.dms[0].content, /playlist!new/);
  assert.match(event.dms[0].content, /No changes were made/);
  dispatcher.close();
  replies.close();
});

test("old random and list selectors return actionable hints without playback", async () => {
  assert.match(legacyHint("pr", ["all"], "", "2"), /Use pr2! for all tracks/);
  assert.match(legacyHint("list", ["cats"], "", ""), /list!playlists/);
  assert.match(legacyHint("list", ["emptycats"], "", ""), /not supported/);
  assert.match(legacyHint("pr", ["memes"], "", ""), /pr!playlist <name>/);
  assert.equal(legacyHint("pr", ["mostplayed"], "", ""), undefined);
  assert.equal(legacyHint("list", ["playlist", "memes"], "", ""), undefined);
  const cfg = config();
  const { log } = logs();
  const replies = new PrivateReplies(cfg, log);
  let operations = 0;
  const dispatcher = new Dispatcher(
    cfg,
    {
      request() {
        operations++;
      },
    },
    replies,
    log,
    undefined,
    Date.now,
    {
      play() {
        operations++;
      },
    },
  );
  for (const command of ["kbpr!all", "kblist!cats", "kbpr!memes"]) {
    const event = message(command);
    await dispatcher.handle(event.event);
    assert.match(event.dms[0].content, /No command was run/);
  }
  assert.equal(operations, 0);
  dispatcher.close();
  replies.close();
});

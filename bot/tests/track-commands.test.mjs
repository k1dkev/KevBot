import assert from "node:assert/strict";
import { test } from "node:test";
import { commandRegistry } from "../dist/commands.js";
import { slashCommandTokens } from "../dist/slash-commands.js";
import { actorId } from "./helpers.mjs";

function run(tokens, request) {
  const command = commandRegistry.get("track");
  return command.execute({ args: command.validate(tokens), authorDiscordId: actorId, api: { request } });
}

test("track rename resolves an exact name and patches as the acting user", async () => {
  const calls = [];
  const response = await run(["rename", "old", "new"], async (actor, path, options) => {
    calls.push({ actor, path, options });
    return path === "/v1/search" ? { data: [{ type: "track", id: 7, name: "old" }] } : { id: 7, name: "new" };
  });
  assert.match(response, /Renamed/);
  assert.equal(calls[1].actor, actorId);
  assert.equal(calls[1].path, "/v1/tracks/7");
  assert.equal(calls[1].options.method, "PATCH");
  assert.deepEqual(calls[1].options.json, { name: "new" });
});

test("track deletion requires an exact match and sends one delete", async () => {
  const calls = [];
  const request = async (_actor, path, options) => {
    calls.push({ path, options });
    return path === "/v1/search" ? { data: [{ type: "track", id: 7, name: "clip" }] } : { id: 7, name: "clip" };
  };
  assert.match(await run(["delete", "missing"], request), /not found/);
  assert.equal(calls.length, 1);
  assert.match(await run(["delete", "clip"], request), /Deleted/);
  assert.equal(calls.at(-1).options.method, "DELETE");
  assert.throws(() => commandRegistry.get("track").validate(["rename", "old"]));
  assert.throws(() => commandRegistry.get("track").validate(["delete", "clip", "extra"]));
});

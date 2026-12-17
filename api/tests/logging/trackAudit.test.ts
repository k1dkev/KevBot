import * as Boom from "@hapi/boom";
import type { Request, Response } from "express";
import type { Config } from "../../src/config/config";
import type { TracksService } from "../../src/services/tracksService";
import { tracksControllerFactory } from "../../src/controllers/tracksController";
import { logContext } from "../../src/logging/context";
import { capture } from "./capture";
import * as fs from "fs";
import { normalizeAudioUpload } from "../../src/services/audioService";

jest.mock("../../src/services/audioService", () => ({ normalizeAudioUpload: jest.fn() }));
jest.mock("../../src/utils/audioUtils", () => ({ stripAudioMetadata: jest.fn().mockResolvedValue(undefined) }));

function response() {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  return res as unknown as Response;
}
function request(body: object = {}) {
  return { params: { id: "7" }, body, auth: { userId: 3, role: "bot" } } as unknown as Request;
}

test("successful track changes log actor and resource IDs without names", async () => {
  const { log, records } = capture();
  const service = {
    patchTrack: jest.fn().mockResolvedValue({ id: 7 }),
    deleteTrack: jest.fn().mockResolvedValue({ id: 7 }),
    restoreTrack: jest.fn().mockResolvedValue({ id: 7 }),
  };
  const controller = tracksControllerFactory({ maxTrackNameLength: 15 } as Config, service as unknown as TracksService);
  await logContext.run(log, async () => {
    await controller.patchTrack(request({ name: "privateclip" }), response());
    await controller.deleteTrack(request(), response());
    await controller.restoreTrack(request({}), response());
  });
  expect(records.map((entry) => entry.msg)).toEqual([
    "audit.track.rename",
    "audit.track.delete",
    "audit.track.restore",
  ]);
  for (const entry of records) expect(entry).toMatchObject({ actor_user_id: 3, actor_type: "bot", track_id: 7 });
  expect(JSON.stringify(records)).not.toContain("privateclip");
});

test("denied track changes do not emit success audit events", async () => {
  const { log, records } = capture();
  const service = { deleteTrack: jest.fn().mockRejectedValue(Boom.forbidden()) };
  const controller = tracksControllerFactory({ maxTrackNameLength: 15 } as Config, service as unknown as TracksService);
  await expect(logContext.run(log, () => controller.deleteTrack(request(), response()))).rejects.toMatchObject({
    output: { statusCode: 403 },
  });
  expect(records).toEqual([]);
});

test("successful upload records the committed track ID and not file or name", async () => {
  const { log, records } = capture();
  jest.mocked(normalizeAudioUpload).mockResolvedValue(2);
  const remove = jest.spyOn(fs.promises, "rm").mockResolvedValue(undefined);
  const service = { postTrack: jest.fn().mockResolvedValue({ id: 9 }) };
  const controller = tracksControllerFactory({ maxTrackNameLength: 15 } as Config, service as unknown as TracksService);
  const req = { ...request({ name: "privateclip" }), file: { path: "/tmp/private-audio-canary.mp3" } } as Request;
  try {
    await logContext.run(log, () => controller.postTrack(req, response()));
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ msg: "audit.track.upload", actor_user_id: 3, actor_type: "bot", track_id: 9 });
    expect(JSON.stringify(records)).not.toMatch(/privateclip|private-audio-canary/);
  } finally {
    remove.mockRestore();
  }
});

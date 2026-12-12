import * as Boom from "@hapi/boom";
import type { Request, Response } from "express";
import type { Config } from "../../src/config/config";
import type { PlaylistsService } from "../../src/services/playlistsService";
import { playlistsControllerFactory } from "../../src/controllers/playlistsController";
import { logContext } from "../../src/logging/context";
import { capture } from "./capture";

const request = (body: object = {}) =>
  ({ params: { id: "7" }, query: {}, body, auth: { userId: 3, role: "bot" } }) as unknown as Request;
const response = () =>
  ({ status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() }) as unknown as Response;

test("playlist audit events capture actor, playlist and changed memberships without names", async () => {
  const { log, records } = capture();
  const service = {
    patchPlaylist: jest.fn().mockResolvedValue({ id: 7 }),
    postPlaylist: jest.fn().mockResolvedValue({ id: 7 }),
    deletePlaylist: jest.fn().mockResolvedValue({ id: 7 }),
    restorePlaylist: jest.fn().mockResolvedValue({ id: 7 }),
    postPlaylistTracks: jest.fn().mockResolvedValue({ playlist_id: 7, added_track_ids: [2] }),
    deletePlaylistTracks: jest.fn().mockResolvedValue({ deleted_track_ids: [2], not_in_playlist_track_ids: [3] }),
  };
  const controller = playlistsControllerFactory(
    { maxPlaylistNameLength: 45 } as Config,
    service as unknown as PlaylistsService,
  );
  await logContext.run(log, async () => {
    await controller.postPlaylist(request({ name: "privateplaylist" }), response());
    await controller.patchPlaylist(request({ name: "privateplaylist" }), response());
    await controller.postPlaylistTracks(request({ track_ids: [2, 3] }), response());
    await controller.deletePlaylistTracks(request({ track_ids: [2, 3] }), response());
    await controller.deletePlaylist(request(), response());
    await controller.restorePlaylist(request(), response());
  });
  expect(records.map((entry) => entry.msg)).toEqual([
    "audit.playlist.create",
    "audit.playlist.rename",
    "audit.playlist.tracks_added",
    "audit.playlist.tracks_removed",
    "audit.playlist.delete",
    "audit.playlist.restore",
  ]);
  for (const entry of records) expect(entry).toMatchObject({ actor_user_id: 3, actor_type: "bot", playlist_id: 7 });
  expect(records[2]).toMatchObject({ changed_count: 1, track_ids: [2] });
  expect(records[3]).toMatchObject({ changed_count: 1, track_ids: [2] });
  expect(JSON.stringify(records)).not.toContain("privateplaylist");
});

test("denied playlist changes do not produce success audit events", async () => {
  const { log, records } = capture();
  const service = { deletePlaylist: jest.fn().mockRejectedValue(Boom.forbidden()) };
  const controller = playlistsControllerFactory(
    { maxPlaylistNameLength: 45 } as Config,
    service as unknown as PlaylistsService,
  );
  await expect(logContext.run(log, () => controller.deletePlaylist(request(), response()))).rejects.toMatchObject({
    output: { statusCode: 403 },
  });
  expect(records).toEqual([]);
});

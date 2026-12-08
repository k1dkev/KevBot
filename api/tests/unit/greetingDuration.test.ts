import { usersServiceFactory } from "../../src/services/usersService";
import type { KevbotDb } from "../../src/db/connection";
import type { Config } from "../../src/config/config";
import type { TracksService } from "../../src/services/tracksService";
import type { PlaylistsService } from "../../src/services/playlistsService";
import type { AuthorizationService } from "../../src/authorization/roles";

function fixture(limit?: number) {
  const values = jest.fn();
  const query = {
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    executeTakeFirst: jest.fn().mockResolvedValue({ id: 1, greeting_track_id: null, greeting_playlist_id: null }),
  };
  const db = { selectFrom: jest.fn().mockReturnValue(query), insertInto: jest.fn().mockReturnValue({ values }) };
  values.mockReturnValue({ onDuplicateKeyUpdate: jest.fn().mockReturnValue({ execute: jest.fn() }) });
  const tracks = { getTrackById: jest.fn() };
  const playlists = {
    getPlaylistById: jest.fn().mockResolvedValue({ deleted_at: null }),
    getPlaylistTracks: jest.fn(),
  };
  const service = usersServiceFactory(
    db as unknown as KevbotDb,
    { maxGreetingDurationInSeconds: limit } as Config,
    tracks as unknown as TracksService,
    playlists as unknown as PlaylistsService,
    {} as AuthorizationService,
  );
  return { service, tracks, playlists, db };
}

test("disabled limit accepts longer tracks and omits policy from the response", async () => {
  const { service, tracks } = fixture();
  tracks.getTrackById.mockResolvedValue({ duration: 12, deleted_at: null });
  const result = await service.putGreeting(1, 1, null, 1);
  expect(result).not.toHaveProperty("max_duration_seconds");
});

test("enabled limit enforces an exclusive boundary for tracks", async () => {
  const { service, tracks, db } = fixture(4);
  tracks.getTrackById.mockResolvedValue({ duration: 4, deleted_at: null });
  await expect(service.putGreeting(1, 1, null, 1)).rejects.toMatchObject({ output: { statusCode: 400 } });
  expect(db.insertInto).not.toHaveBeenCalled();
  tracks.getTrackById.mockResolvedValue({ duration: 3.9, deleted_at: null });
  await expect(service.putGreeting(1, 1, null, 1)).resolves.toBeDefined();
});

test("enabled limit rejects playlists containing an over-limit track", async () => {
  const { service, playlists, db } = fixture(4);
  playlists.getPlaylistTracks.mockResolvedValue([{ duration: 2 }, { duration: 4 }]);
  await expect(service.putGreeting(1, null, 3, 1)).rejects.toMatchObject({ output: { statusCode: 400 } });
  expect(db.insertInto).not.toHaveBeenCalled();
  playlists.getPlaylistTracks.mockResolvedValue([{ duration: 2 }, { duration: 3.9 }]);
  await expect(service.putGreeting(1, null, 3, 1)).resolves.toBeDefined();
});

import { KevbotDb } from "../db/connection";
import { TracksService } from "./tracksService";
import { Transaction } from "kysely";
import { Database } from "../db/schema";
import * as Boom from "@hapi/boom";

export const PLAY_TYPE = {
  PLAY: 0,
  PLAY_RANDOM: 1,
  GREETING: 2,
  RAID: 3,
  FAREWELL: 4,
  PLAYLIST_GREETING: 5,
  PLAYLIST: 6,
} as const;

export type PlayType = (typeof PLAY_TYPE)[keyof typeof PLAY_TYPE];

export const PLAYBACK_KIND_TO_TYPE = {
  play: PLAY_TYPE.PLAY,
  random: PLAY_TYPE.PLAY_RANDOM,
  greeting: PLAY_TYPE.GREETING,
  raid: PLAY_TYPE.RAID,
  farewell: PLAY_TYPE.FAREWELL,
  playlist_greeting: PLAY_TYPE.PLAYLIST_GREETING,
  playlist: PLAY_TYPE.PLAYLIST,
} as const;

export type PlaybackKind = keyof typeof PLAYBACK_KIND_TO_TYPE;

export const PLAY_TYPES_OF_TOTAL_PLAY_COUNT: PlayType[] = [
  PLAY_TYPE.PLAY,
  PLAY_TYPE.RAID,
  PLAY_TYPE.PLAY_RANDOM,
  PLAY_TYPE.PLAYLIST,
];

export function playsServiceFactory(db: KevbotDb, tracksService: TracksService) {
  const recordTrackPlay = async (
    trx: Transaction<Database>,
    track_id: number,
    play_type: PlayType,
    user_id: number,
    event: PlaybackEvent,
  ) => {
    await trx
      .insertInto("track_plays")
      .values({
        track_id,
        play_type,
        user_id,
        event_id: event.event_id,
        source_type: event.source_type,
        playlist_id: event.playlist_id ?? null,
        playlist_session_id: event.playlist_session_id ?? null,
      })
      .execute();

    // Increment raw_total_play_count
    await trx
      .insertInto("track_play_counts")
      .values({
        track_id,
        raw_total_play_count: 1,
      })
      .onDuplicateKeyUpdate((eb) => ({
        raw_total_play_count: eb("raw_total_play_count", "+", 1),
      }))
      .execute();

    // Increment total_play_count if needed
    if (PLAY_TYPES_OF_TOTAL_PLAY_COUNT.includes(play_type)) {
      await trx
        .updateTable("track_play_counts")
        .where("track_id", "=", track_id)
        .set((eb) => ({
          total_play_count: eb("total_play_count", "+", 1),
        }))
        .execute();
    }

    // Increment play_type count
    await trx
      .insertInto("track_play_type_counts")
      .values({
        track_id,
        play_type,
        play_count: 1,
      })
      .onDuplicateKeyUpdate((eb) => ({
        play_type,
        play_count: eb("play_count", "+", 1),
      }))
      .execute();
  };

  interface PlaybackEvent {
    event_id: string;
    track_id: number;
    play_type: PlayType;
    source_type: string;
    playlist_id?: number;
    playlist_session_id?: string;
  }
  const reportPlayback = async (event: PlaybackEvent, userId: number) => {
    const checkPrior = (
      prior:
        | {
            user_id: number | null;
            track_id: number;
            play_type: number;
            source_type: string | null;
            playlist_id: number | null;
            playlist_session_id?: string | null;
          }
        | undefined,
    ) => {
      if (
        !prior ||
        prior.user_id !== userId ||
        prior.track_id !== event.track_id ||
        prior.play_type !== event.play_type ||
        prior.source_type !== event.source_type ||
        prior.playlist_id !== (event.playlist_id ?? null) ||
        (prior.playlist_session_id ?? null) !== (event.playlist_session_id ?? null)
      )
        throw Boom.conflict("Playback event identity was already used for a different report");
      return { event_id: event.event_id, duplicate: true };
    };
    const findPrior = async () => {
      const current = await db
        .selectFrom("track_plays")
        .selectAll()
        .where("event_id", "=", event.event_id)
        .executeTakeFirst();
      return (
        current ??
        (await db
          .selectFrom("legacy_playback_events")
          .selectAll()
          .where("event_id", "=", event.event_id)
          .executeTakeFirst())
      );
    };
    const prior = await findPrior();
    if (prior) return checkPrior(prior);
    try {
      await db.transaction().execute(async (trx) => {
        const track = await tracksService.getTrackById(event.track_id, trx);
        if (track.deleted_at) throw Boom.notFound("Track not found");
        if (event.play_type === PLAY_TYPE.FAREWELL && track.duration >= 4)
          throw Boom.badRequest("Farewell duration must be less than 4 seconds");
        if (event.play_type === PLAY_TYPE.PLAYLIST_GREETING && event.playlist_id === undefined)
          throw Boom.badRequest("Playlist greeting requires a playlist selection");
        if (event.playlist_id !== undefined) {
          const playlist = await trx
            .selectFrom("playlists")
            .selectAll()
            .where("id", "=", event.playlist_id)
            .where("deleted_at", "is", null)
            .executeTakeFirst();
          if (!playlist) throw Boom.notFound("Playlist not found");
          if (
            event.play_type !== PLAY_TYPE.PLAY_RANDOM &&
            event.play_type !== PLAY_TYPE.PLAYLIST_GREETING &&
            event.play_type !== PLAY_TYPE.PLAYLIST
          )
            throw Boom.badRequest("Only random and playlist-greeting events may report a playlist selection");
          const member = await trx
            .selectFrom("playlist_tracks")
            .select("track_id")
            .where("playlist_id", "=", event.playlist_id)
            .where("track_id", "=", event.track_id)
            .executeTakeFirst();
          if (!member) throw Boom.badRequest("Track is not a member of the selected playlist");
        }
        if (event.playlist_id !== undefined) {
          if (event.playlist_session_id) {
            await trx
              .insertInto("playlist_plays")
              .values({ playlist_id: event.playlist_id, user_id: userId, session_id: event.playlist_session_id })
              .onDuplicateKeyUpdate({ session_id: event.playlist_session_id })
              .execute();
            const session = await trx
              .selectFrom("playlist_plays")
              .selectAll()
              .where("session_id", "=", event.playlist_session_id)
              .executeTakeFirstOrThrow();
            if (session.playlist_id !== event.playlist_id || session.user_id !== userId)
              throw Boom.conflict("Playlist session belongs to a different playlist or user");
          } else {
            await trx
              .insertInto("playlist_plays")
              .values({ playlist_id: event.playlist_id, user_id: userId })
              .execute();
          }
        }
        await recordTrackPlay(trx, event.track_id, event.play_type, userId, event);
      });
      return { event_id: event.event_id, duplicate: false };
    } catch (error) {
      if ((error as { code?: string }).code !== "ER_DUP_ENTRY") throw error;
      // InnoDB waits for the first writer before returning duplicate-key failure.
      const prior = await findPrior();
      return checkPrior(prior);
    }
  };

  return {
    reportPlayback,
  };
}

export type PlaysService = ReturnType<typeof playsServiceFactory>;

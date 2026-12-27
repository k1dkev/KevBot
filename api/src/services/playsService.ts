import { randomUUID } from "node:crypto";
import { KevbotDb } from "../db/connection";
import { TracksService } from "./tracksService";
import { Transaction } from "kysely";
import { Database, PlayOrigin } from "../db/schema";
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
  sequential: PLAY_TYPE.PLAYLIST,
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
    sessionId: number | null,
    origin: PlayOrigin,
  ) => {
    await trx
      .insertInto("track_play_events")
      .values({
        track_id,
        play_type,
        user_id,
        origin,
        event_id: event.event_id,
        source_type: event.source_type,
        playlist_session_id: sessionId,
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
  const reportPlayback = async (event: PlaybackEvent, userId: number, origin: PlayOrigin) => {
    const findPrior = async () =>
      db
        .selectFrom("track_play_events as event")
        .leftJoin("playlist_play_sessions as session", "session.id", "event.playlist_session_id")
        .select([
          "event.user_id",
          "event.origin",
          "event.track_id",
          "event.play_type",
          "event.source_type",
          "session.playlist_id",
          "session.session_id as session_uuid",
        ])
        .where("event.event_id", "=", event.event_id)
        .executeTakeFirst();
    const checkPrior = (prior: Awaited<ReturnType<typeof findPrior>>) => {
      if (
        !prior ||
        prior.user_id !== userId ||
        prior.origin !== origin ||
        prior.track_id !== event.track_id ||
        prior.play_type !== event.play_type ||
        prior.source_type !== event.source_type ||
        prior.playlist_id !== (event.playlist_id ?? null) ||
        (event.play_type === PLAY_TYPE.PLAYLIST && prior.session_uuid !== event.playlist_session_id)
      )
        throw Boom.conflict("Playback event identity was already used for a different report");
      return { event_id: event.event_id, duplicate: true };
    };
    const prior = await findPrior();
    if (prior) return checkPrior(prior);
    try {
      await db.transaction().execute(async (trx) => {
        const track = await tracksService.getTrackById(event.track_id, trx);
        if (track.deleted_at) throw Boom.notFound("Track not found");
        if (event.play_type === PLAY_TYPE.FAREWELL && track.duration >= 4)
          throw Boom.badRequest("Farewell duration must be less than 4 seconds");
        if (event.playlist_id !== undefined) {
          const playlist = await trx
            .selectFrom("playlists")
            .selectAll()
            .where("id", "=", event.playlist_id)
            .where("deleted_at", "is", null)
            .executeTakeFirst();
          if (!playlist) throw Boom.notFound("Playlist not found");
          const member = await trx
            .selectFrom("playlist_tracks")
            .select("track_id")
            .where("playlist_id", "=", event.playlist_id)
            .where("track_id", "=", event.track_id)
            .executeTakeFirst();
          if (!member) throw Boom.badRequest("Track is not a member of the selected playlist");
        }
        let sessionId: number | null = null;
        if (event.playlist_id !== undefined) {
          const sessionUuid = event.playlist_session_id ?? randomUUID();
          await trx
            .insertInto("playlist_play_sessions")
            .values({ playlist_id: event.playlist_id, user_id: userId, session_id: sessionUuid, origin })
            .onDuplicateKeyUpdate({ session_id: sessionUuid })
            .execute();
          const session = await trx
            .selectFrom("playlist_play_sessions")
            .selectAll()
            .where("session_id", "=", sessionUuid)
            .executeTakeFirstOrThrow();
          if (session.playlist_id !== event.playlist_id || session.user_id !== userId || session.origin !== origin)
            throw Boom.conflict("Playlist session belongs to a different playlist or user");
          sessionId = session.id;
        }
        await recordTrackPlay(trx, event.track_id, event.play_type, userId, event, sessionId, origin);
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

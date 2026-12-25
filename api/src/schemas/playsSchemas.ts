import { z } from "zod";
import { PLAYBACK_KIND_TO_TYPE, PlaybackKind } from "../services/playsService";
import { poolSourceTypes } from "./librarySchemas";

export const playbackEventBodySchema = z
  .object({
    event_id: z
      .string()
      .uuid()
      .transform((value) => value.toLowerCase()),
    track_id: z.number().int().positive(),
    play_type: z.enum(["play", "random", "greeting", "raid", "farewell", "sequential"]),
    source: z.enum(poolSourceTypes).optional(),
    playlist_id: z.number().int().positive().optional(),
    playlist_session_id: z
      .string()
      .uuid()
      .transform((value) => value.toLowerCase())
      .optional(),
  })
  .strict()
  .superRefine(({ play_type, source, playlist_id, playlist_session_id }, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (play_type === "random" && !source) issue("source", "Random play requires a source");
    if (play_type === "sequential" && (source !== "playlist" || !playlist_session_id))
      issue("source", "Sequential playback requires a playlist source and session ID");
    if (play_type !== "sequential" && playlist_session_id)
      issue("playlist_session_id", "Session ID is only valid for sequential playback");
    if (source === "playlist" && !playlist_id) issue("playlist_id", "Playlist source requires a playlist ID");
    if (source !== "playlist" && playlist_id) issue("playlist_id", "Playlist ID requires a playlist source");
    if (
      source &&
      play_type !== "random" &&
      play_type !== "sequential" &&
      !(source === "playlist" && (play_type === "greeting" || play_type === "farewell"))
    )
      issue("source", "Source is not valid for this play type");
  })
  .transform(({ event_id, track_id, play_type, source, playlist_id, playlist_session_id }) => ({
    event_id,
    track_id,
    play_type: PLAYBACK_KIND_TO_TYPE[play_type as PlaybackKind],
    source_type: source ?? "direct",
    playlist_id,
    playlist_session_id,
  }));

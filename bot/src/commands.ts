import { manageTrack } from "./track-commands.js";
import { searchLibrary } from "./search-command.js";
import { uploadTrack } from "./upload-commands.js";
import type { CommandAttachment } from "./replies.js";
import { preferenceCommands } from "./preference-commands.js";
import { listLibrary } from "./list-command.js";
import type { BotApiClient } from "./api-client.js";
import { PlaybackError, type PlaybackPool, type PlaybackService } from "./playback.js";
import {
  addTracksToPlaylist,
  createPlaylist,
  deletePlaylist,
  removeTracksFromPlaylist,
  listPlaylists,
} from "./library-commands.js";
export const helpSelectors = ["kb", "kevbot", "kev-bot"] as const;
export const greetingTypes: Readonly<Record<string, "track" | "playlist">> = {
  track: "track",
  playlist: "playlist",
};
const sourceNames = {
  mostplayed: "most_played",
  myuploads: "my_uploads",
  playhistory: "play_history",
  uploadhistory: "upload_history",
} as const;
export interface ParsedArgs {
  tokens: string[];
  pool?: PlaybackPool;
  limit?: number;
  page?: number;
  greetingType?: "track" | "playlist";
  trackName?: string;
  channelNumber?: number;
  searchQuery?: string;
  searchType?: "both" | "tracks" | "playlists";
}
export class UsageError extends Error {}
export interface CommandDefinition {
  name: string;
  usage: string;
  description: string;
  guildOnly: boolean;
  followup?: number;
  validate(tokens: string[]): ParsedArgs;
  execute?(context: {
    prefix: string;
    postfix?: string;
    args: ParsedArgs;
    authorDiscordId: string;
    guildId: string | null;
    voiceChannelId: string | null;
    attachments?: readonly CommandAttachment[];
    api: BotApiClient;
    playback?: PlaybackService;
  }): string | Promise<string>;
}
const count = (tokens: string[], min: number, max = min) => {
  if (tokens.length < min || tokens.length > max) throw new UsageError("Invalid argument count.");
};
const name = (value: string | undefined, max: number) => {
  if (!value || !/^[a-z0-9]+$/.test(value) || value.length > max)
    throw new UsageError(`Names require lowercase letters/digits, at most ${max} characters.`);
};
const track = (tokens: string[]) => {
  count(tokens, 1);
  name(tokens[0], 15);
  return { tokens };
};
const playlist = (tokens: string[]) => {
  count(tokens, 1);
  name(tokens[0], 45);
  return { tokens };
};
const empty = (tokens: string[]) => {
  count(tokens, 0);
  return { tokens };
};
function pool(tokens: string[]): ParsedArgs {
  const [action, ...rest] = tokens;
  if (!action) return { tokens, pool: { type: "all_tracks" } };
  if (action === "playlist") {
    count(rest, 1);
    name(rest[0], 45);
    return { tokens, pool: { type: "playlist", name: rest[0]! } };
  }
  if (!Object.hasOwn(sourceNames, action))
    throw new UsageError("Use playlist, mostplayed, myuploads, playhistory, or uploadhistory.");
  const type = sourceNames[action as keyof typeof sourceNames];
  const bounded = type !== "my_uploads";
  if (rest.length) throw new UsageError("Use --limit <number> instead of a positional length.");
  return { tokens, pool: { type }, ...(bounded ? { limit: 25 } : {}) };
}
function randomPool(tokens: string[]): ParsedArgs {
  const sourceTokens: string[] = [];
  let limit: number | undefined;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!;
    if (!token.startsWith("--")) {
      sourceTokens.push(token);
      continue;
    }
    if (token !== "--limit" || limit !== undefined) throw new UsageError("Use --limit at most once.");
    const value = tokens[++index];
    if (!value || !/^[1-9]\d*$/.test(value) || Number(value) > 100)
      throw new UsageError("--limit must be from 1 through 100.");
    limit = Number(value);
  }
  const parsed = pool(sourceTokens);
  if (
    limit !== undefined &&
    (parsed.pool?.type === "all_tracks" || parsed.pool?.type === "playlist" || parsed.pool?.type === "my_uploads")
  )
    throw new UsageError("--limit is supported for mostplayed, playhistory, and uploadhistory.");
  return { ...parsed, ...(limit === undefined ? {} : { limit }) };
}

function preference(tokens: string[]): ParsedArgs {
  const [action, ...args] = tokens;
  if (action === "get" || action === "clear") {
    count(args, 0);
    return { tokens };
  }
  if (action !== "set") throw new UsageError("Use set, get, or clear.");
  count(args, 1, 2);
  const [value, flag] = args;
  if (flag && flag !== "--track" && flag !== "--playlist") throw new UsageError("Use set <name> [--track|--playlist].");
  const explicit = flag?.slice(2) as "track" | "playlist" | undefined;
  name(value, explicit === "track" ? 15 : 45);
  return { tokens, greetingType: explicit };
}
function search(tokens: string[]): ParsedArgs {
  count(tokens, 1, 23);
  const queryTokens: string[] = [];
  let type: "both" | "tracks" | "playlists" | undefined;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!;
    if (/^type:(both|tracks|playlists)$/.test(token))
      throw new UsageError("Use --type <both|tracks|playlists> instead of type:<value>.");
    if (!token.startsWith("--")) {
      queryTokens.push(token);
      continue;
    }
    if (token !== "--type" || type !== undefined) throw new UsageError("Use --type at most once.");
    const value = tokens[++index];
    if (value !== "both" && value !== "tracks" && value !== "playlists")
      throw new UsageError("--type must be both, tracks, or playlists.");
    type = value;
  }
  const query = queryTokens.join(" ").trim();
  if (!query || query.length > 100) throw new UsageError("Search text must contain 1–100 characters.");
  return { tokens, searchQuery: query, searchType: type ?? "both" };
}

const playlistCommand = (tokens: string[]): ParsedArgs => {
  const [action, ...args] = tokens;
  if (action === "list") {
    count(args, 0);
    return { tokens };
  }
  if (action === "new") playlist(args);
  else if (action === "delete") {
    count(args, 1, 2);
    playlist(args.slice(0, 1));
    if (args[1] !== undefined && args[1] !== "--confirm")
      throw new UsageError("Use --confirm to delete a populated playlist.");
  } else if (action === "add" || action === "remove") {
    count(args, 2, 100);
    playlist(args.slice(0, 1));
    args.slice(1).forEach((item) => name(item, 15));
  } else throw new UsageError("Use playlist!new, delete, add, remove, or list.");
  return { tokens };
};
const pending = (
  name: string,
  usage: string,
  description: string,
  followup: number,
  validate: CommandDefinition["validate"],
  guildOnly = false,
): CommandDefinition => ({ name, usage, description, followup, validate, guildOnly });

export const commands: readonly CommandDefinition[] = [
  {
    name: "p",
    usage: "p!track",
    description: "Play an exact track in your voice channel.",
    guildOnly: true,
    validate: track,
    execute: ({ args, authorDiscordId, guildId, voiceChannelId, playback }) => {
      if (!playback || !guildId) throw new PlaybackError("closed");
      return playback.play({
        kind: "play",
        trackName: args.tokens[0],
        actorDiscordId: authorDiscordId,
        guildId,
        voiceChannelId,
      });
    },
  },
  {
    name: "pr",
    usage: "pr![playlist <name>|mostplayed|myuploads|playhistory|uploadhistory] [--limit <number>]",
    description: "Play a random track from a typed source or named playlist.",
    guildOnly: true,
    validate: randomPool,
    execute: ({ args, authorDiscordId, guildId, voiceChannelId, playback }) => {
      if (!playback || !guildId) throw new PlaybackError("closed");
      return playback.play({
        kind: "random",
        pool: args.pool,
        limit: args.limit,
        actorDiscordId: authorDiscordId,
        guildId,
        voiceChannelId,
      });
    },
  },
  {
    name: "raid",
    usage: "raid!track channel-number",
    description: "Play an exact track in a numbered guild voice channel.",
    guildOnly: true,
    validate: (tokens) => {
      count(tokens, 2);
      name(tokens[0], 15);
      if (!/^[1-9]\d*$/.test(tokens[1]!) || !Number.isSafeInteger(Number(tokens[1])))
        throw new UsageError("Channel number must be a positive integer.");
      return { tokens, trackName: tokens[0], channelNumber: Number(tokens[1]) };
    },
    execute: ({ args, authorDiscordId, guildId, playback }) => {
      if (!playback || !guildId) throw new PlaybackError("closed");
      return playback.play({
        kind: "raid",
        trackName: args.trackName,
        actorDiscordId: authorDiscordId,
        guildId,
        voiceChannelId: null,
        channelNumber: args.channelNumber,
      });
    },
  },
  {
    name: "list",
    usage:
      "list![playlist <name>|playlists|mostplayed|myuploads|playhistory|uploadhistory] [--limit <number>] [--page <number>]",
    description: "List tracks, playlists, or history.",
    guildOnly: false,
    validate: (tokens) => {
      const sourceTokens: string[] = [];
      let page = 1;
      let limit: number | undefined;
      const seen = new Set<string>();
      for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index]!;
        if (!token.startsWith("--")) {
          sourceTokens.push(token);
          continue;
        }
        if ((token !== "--page" && token !== "--limit") || seen.has(token))
          throw new UsageError("Use --page and --limit at most once each.");
        seen.add(token);
        const value = tokens[++index];
        const max = token === "--page" ? 1000000 : 100;
        if (!value || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > max)
          throw new UsageError(`${token} must be from 1 through ${max}.`);
        if (token === "--page") page = Number(value);
        else limit = Number(value);
      }
      if (sourceTokens[0] === "playlists") {
        count(sourceTokens, 1);
        if (seen.size) throw new UsageError("Playlist listing does not support --page or --limit yet.");
        return { tokens: sourceTokens };
      }
      const parsed = pool(sourceTokens);
      if (sourceTokens.length > (sourceTokens[0] === "playlist" ? 2 : 1))
        throw new UsageError("Use --limit <number> to choose the page size.");
      return { ...parsed, ...(limit === undefined ? {} : { limit }), page };
    },
    execute: (context) => (context.args.tokens[0] === "playlists" ? listPlaylists(context) : listLibrary(context)),
  },
  {
    name: "search",
    usage: "search!query [--type both|tracks|playlists]",
    description: "Search tracks and playlists.",
    guildOnly: false,
    validate: search,
    execute: searchLibrary,
  },
  {
    name: "upload",
    usage: "upload![name <track>] + MP3 attachment",
    description: "Upload an MP3, optionally specifying its track name.",
    guildOnly: false,
    execute: uploadTrack,
    validate: (tokens) => {
      if (!tokens.length) return { tokens };
      count(tokens, 2);
      if (tokens[0] !== "name") throw new UsageError("Use upload!name <track> with an MP3 attachment.");
      name(tokens[1], 15);
      return { tokens };
    },
  },
  {
    name: "help",
    usage: "help!kb | help!kevbot | help!kev-bot",
    description: "Show actual command implementation status and usage.",
    guildOnly: false,
    execute: ({ prefix, postfix }) => renderHelp(prefix, postfix),
    validate: (tokens) => {
      count(tokens, 1);
      if (!(helpSelectors as readonly string[]).includes(tokens[0]!))
        throw new UsageError("Use a help selector: kb, kevbot, kev-bot.");
      return { tokens };
    },
  },
  ...(["greeting", "farewell"] as const).map((kind): CommandDefinition => ({
    name: kind,
    usage: `${kind}!set <name> [--track|--playlist] | ${kind}!get | ${kind}!clear`,
    description: `Manage your ${kind}.`,
    guildOnly: false,
    validate: preference,
    execute: (context) => {
      const [action, ...args] = context.args.tokens;
      const selected = { ...context, args: { ...context.args, tokens: action === "set" ? [args[0]!] : [] } };
      if (kind === "greeting") {
        if (action === "set") return preferenceCommands.setGreeting(selected);
        if (action === "get") return preferenceCommands.getGreeting(selected);
        return preferenceCommands.deleteGreeting(selected);
      }
      if (action === "set") return preferenceCommands.setFarewell(selected);
      if (action === "get") return preferenceCommands.getFarewell(selected);
      return preferenceCommands.deleteFarewell(selected);
    },
  })),
  {
    name: "track",
    usage: "track!rename <track> <new-name> | track!delete <track>",
    description: "Rename or delete a track you own.",
    guildOnly: false,
    validate: (tokens) => {
      const [action, ...args] = tokens;
      if (action === "rename") count(args, 2);
      else if (action === "delete") count(args, 1);
      else throw new UsageError("Use track!rename or track!delete.");
      args.forEach((value) => name(value, 15));
      return { tokens };
    },
    execute: manageTrack,
  },
  {
    name: "playlist",
    usage: "playlist!new|delete|add|remove|list ...",
    description: "Manage playlists. Delete populated playlists with --confirm.",
    guildOnly: false,
    validate: playlistCommand,
    execute: (context) => {
      const [action, ...tokens] = context.args.tokens;
      const selected = { ...context, args: { ...context.args, tokens } };
      switch (action) {
        case "new":
          return createPlaylist(selected);
        case "delete":
          return deletePlaylist(selected);
        case "add":
          return addTracksToPlaylist(selected);
        case "remove":
          return removeTracksFromPlaylist(selected);
        case "list":
          return listPlaylists(selected);
        default:
          throw new UsageError("Unknown playlist action.");
      }
    },
  },
];
export const commandRegistry: ReadonlyMap<string, CommandDefinition> = new Map(
  commands.map((command) => [command.name, command]),
);

export function renderHelp(prefix: string, postfix = ""): string {
  const implemented = commands.filter((command) => command.execute).map((command) => command.name);
  const pending = commands.filter((command) => !command.execute).map((command) => command.name);
  return [
    `KevBot command foundation — ${prefix}<command>${postfix}!<arguments>`,
    `Implemented: ${implemented.join(", ")}.`,
    `Still pending: ${pending.join(", ")}.`,
    ...commands.map(
      (command) =>
        `${command.name} — ${command.execute ? "implemented" : `not implemented (#${command.followup})`}${command.guildOnly ? "; guild only" : "; DM or guild"}\n${prefix}${command.usage.replace("!", `${postfix}!`)}\n${command.description}`,
    ),
    "Random and list sources: playlist <name>, mostplayed, myuploads, playhistory, uploadhistory.",
    "Use playlist <name> to select a playlist; names are not reserved.",
    "Ranked/history defaults are 25, maximum 100. Tracks and playlists named allcats or all are ordinary names.",
    "Set a greeting or farewell by unique name, or append --track or --playlist to disambiguate.",
  ].join("\n\n");
}

export function parseCommand(
  content: string,
  prefix: string,
  postfix = "",
): { command: string; tokens: string[] } | null {
  const text = content.trim();
  if (!text.startsWith(prefix)) return null;
  if (text.length > 2000) throw new UsageError("Command is too long.");
  const body = text.slice(prefix.length);
  const delimiter = body.indexOf("!");
  if (delimiter < 0) throw new UsageError("Use <prefix><command>!<arguments>.");
  if (body.indexOf("!", delimiter + 1) >= 0) throw new UsageError("Use only one command separator after the prefix.");
  const rawCommand = body.slice(0, delimiter).trim().toLowerCase();
  if (postfix && !rawCommand.endsWith(postfix)) return null;
  const command = postfix ? rawCommand.slice(0, -postfix.length) : rawCommand;
  if (!/^[a-z]+$/.test(command)) throw new UsageError("Invalid command name.");
  return {
    command,
    tokens: body
      .slice(delimiter + 1)
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean),
  };
}

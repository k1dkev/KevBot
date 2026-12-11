import { z } from "zod";
import type { BotApiClient } from "./api-client.js";
import type { ParsedArgs } from "./commands.js";

type ListContext = { args: ParsedArgs; authorDiscordId: string; api: BotApiClient };

const paginationSchema = z
  .object({
    total: z.number().int().nonnegative(),
    limit: z.number().int().positive(),
    offset: z.number().int().nonnegative(),
  })
  .passthrough();
const trackItemSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string(),
    playable: z.boolean(),
    unavailable_reason: z.string().nullable(),
    ordinary_play_count: z.number().int().nonnegative().optional(),
    created_at: z.string().optional(),
  })
  .passthrough();
const playEventSchema = z
  .object({
    event_id: z.number().int().positive(),
    track_id: z.number().int().positive(),
    played_at: z.string(),
    play_type: z.number().int(),
    name: z.string().nullable(),
    playable: z.boolean(),
    unavailable_reason: z.string().nullable(),
  })
  .passthrough();
const poolResponseSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("tracks"), data: z.array(trackItemSchema), pagination: paginationSchema }).passthrough(),
  z
    .object({ kind: z.literal("play_events"), data: z.array(playEventSchema), pagination: paginationSchema })
    .passthrough(),
]);
const playlistSchema = z.array(z.object({ id: z.number().int().positive(), name: z.string() }).passthrough());

const pageSize = 25;
const maxReplyCharacters = 16_000;
const oversizedMessage = "This list is too large to display. Reduce --limit and try again.";
const playTypes: Readonly<Record<number, string>> = {
  0: "play",
  1: "random",
  2: "greeting",
  3: "raid",
  4: "farewell",
  5: "playlist greeting",
};

function safeName(value: string | null, trackId: number): string {
  return (value ?? `Unknown track #${trackId}`).replace(/[\r\n\u0000-\u001f\u007f]/g, " ").slice(0, 100);
}

function timestamp(value: string | undefined): string {
  if (!value) return "unknown time";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "unknown time" : `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function unavailable(reason: string | null, playable: boolean): string {
  if (playable) return "";
  const detail = reason === "missing_track" ? "missing" : reason === "deleted_track" ? "deleted" : "unavailable";
  return ` [${detail}]`;
}

async function resolveSource(context: ListContext) {
  const pool = context.args.pool ?? { type: "all_tracks" as const };
  if (pool.type !== "playlist")
    return { kind: "source" as const, source: pool.type, title: pool.type.replaceAll("_", " ") };
  const playlists = await context.api.request(context.authorDiscordId, "/v1/playlists", {
    query: { name: pool.name },
    schema: playlistSchema,
  });
  const match = playlists.find((playlist) => playlist.name === pool.name);
  if (!match) return { kind: "missing" as const, error: `Playlist '${pool.name}' was not found.` };
  return {
    kind: "source" as const,
    source: "playlist" as const,
    playlistId: match.id,
    title: `playlist '${match.name}'`,
  };
}

async function fetchPage(context: ListContext, source: string, offset: number, limit: number, playlistId?: number) {
  return context.api.request(context.authorDiscordId, "/v1/library/pools", {
    query: { source, playlist_id: playlistId, limit, offset },
    schema: poolResponseSchema,
  });
}

function tableCell(value: string, width: number): string {
  const cleaned = value.replace(/[\r\n\u0000-\u001f\u007f`|]/g, " ");
  return cleaned.length <= width ? cleaned.padEnd(width) : `${cleaned.slice(0, width - 1)}~`;
}

function displayTrack(value: string | null, id: number, reason: string | null, playable: boolean): string {
  const name = value === null ? `#${id}` : safeName(value, id);
  const status = unavailable(reason, playable);
  const maxName = Math.max(1, 25 - status.length);
  return (name.length <= maxName ? name : `${name.slice(0, maxName - 1)}~`) + status;
}

function formatTable(
  kind: "tracks" | "play_events",
  rows: (z.infer<typeof trackItemSchema> | z.infer<typeof playEventSchema>)[],
  source: string,
) {
  const columns =
    kind === "play_events"
      ? [
          { name: "Track", width: 25 },
          { name: "Played (UTC)", width: 16 },
          { name: "Type", width: 17 },
        ]
      : source === "upload_history"
        ? [
            { name: "Track", width: 25 },
            { name: "Uploaded (UTC)", width: 16 },
          ]
        : [
            { name: "Track", width: 25 },
            { name: "Direct plays", width: 12 },
          ];
  const border = `+${columns.map(({ width }) => "-".repeat(width + 2)).join("+")}+`;
  const row = (values: string[]) =>
    `| ${columns.map(({ width }, index) => tableCell(values[index] ?? "", width)).join(" | ")} |`;
  const output = [border, row(columns.map(({ name }) => name)), border];
  let lastLetter = "";
  for (const entry of rows) {
    if (kind === "play_events") {
      const event = entry as z.infer<typeof playEventSchema>;
      output.push(
        row([
          displayTrack(event.name, event.track_id, event.unavailable_reason, event.playable),
          timestamp(event.played_at).replace(/ UTC$/, ""),
          playTypes[event.play_type] ?? "unknown play",
        ]),
      );
    } else {
      const track = entry as z.infer<typeof trackItemSchema>;
      const trackName = safeName(track.name, track.id);
      if (["all_tracks", "my_uploads", "playlist"].includes(source)) {
        const first = trackName.charAt(0).toUpperCase();
        const letter = /^[A-Z]$/.test(first) ? first : "#";
        if (letter !== lastLetter) {
          if (lastLetter) output.push(border);
          output.push(`| ${letter.padEnd(border.length - 4)} |`, border);
          lastLetter = letter;
        }
      }
      output.push(
        row([
          displayTrack(track.name, track.id, track.unavailable_reason, track.playable),
          source === "upload_history"
            ? timestamp(track.created_at).replace(/ UTC$/, "")
            : track.ordinary_play_count === undefined
              ? "-"
              : String(track.ordinary_play_count),
        ]),
      );
    }
  }
  output.push(border);
  return output;
}

export async function listLibrary(context: ListContext): Promise<string> {
  const resolved = await resolveSource(context);
  if (resolved.kind === "missing") return resolved.error;
  const limit = context.args.limit ?? pageSize;
  const pageNumber = context.args.page ?? 1;
  const offset = (pageNumber - 1) * limit;
  const page = await fetchPage(context, resolved.source, offset, limit, resolved.playlistId);
  const total = page.pagination.total;
  if (!total) return `No entries in ${resolved.title} (0).`;
  const totalPages = Math.ceil(total / limit);
  if (pageNumber > totalPages)
    return `Page ${pageNumber} is out of range for ${resolved.title}; there are ${totalPages} pages.`;
  const lines = formatTable(page.kind, page.data, resolved.source);
  const label = `${resolved.title} (${total}; page ${pageNumber} of ${totalPages})`;
  const hint = totalPages > 1 ? "\nUse --page <number> to browse (or page in /list)." : "";
  const response = `\`\`\`\n${label}\n${lines.join("\n")}${hint}\n\`\`\``;
  return response.length <= maxReplyCharacters ? response : oversizedMessage;
}

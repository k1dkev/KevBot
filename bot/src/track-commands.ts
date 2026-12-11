import { z } from "zod";
import { ApiClientError, type BotApiClient } from "./api-client.js";
import type { ParsedArgs } from "./commands.js";

const searchSchema = z
  .object({
    data: z.array(z.object({ type: z.string(), id: z.number().int().positive(), name: z.string() }).passthrough()),
  })
  .passthrough();
const trackSchema = z.object({ id: z.number().int().positive(), name: z.string() }).passthrough();

type Context = { args: ParsedArgs; authorDiscordId: string; api: BotApiClient };

export async function manageTrack({ args, authorDiscordId, api }: Context): Promise<string> {
  const [action, name, newName] = args.tokens;
  const results = await api.request(authorDiscordId, "/v1/search", {
    query: { q: name, type: "tracks" },
    schema: searchSchema,
  });
  const track = results.data.find((item) => item.type === "track" && item.name === name);
  if (!track) return `Track '${name}' was not found.`;
  try {
    await api.request(authorDiscordId, `/v1/tracks/${track.id}`, {
      method: action === "rename" ? "PATCH" : "DELETE",
      ...(action === "rename" ? { json: { name: newName } } : {}),
      schema: trackSchema,
    });
    return action === "rename" ? `Renamed track '${name}' to '${newName}'.` : `Deleted track '${name}'.`;
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 409 && action === "rename")
      return `A track named '${newName}' already exists.`;
    throw error;
  }
}

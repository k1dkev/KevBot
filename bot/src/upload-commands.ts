import { z } from "zod";
import { ApiClientError, type BotApiClient } from "./api-client.js";
import type { ParsedArgs } from "./commands.js";
import type { CommandAttachment } from "./replies.js";

const MAX_UPLOAD_BYTES = 3_000_000;
const trackSchema = z.object({ id: z.number().int().positive(), name: z.string(), duration: z.number() }).passthrough();
type UploadContext = {
  args: ParsedArgs;
  prefix?: string;
  postfix?: string;
  authorDiscordId: string;
  attachments?: readonly CommandAttachment[];
  api: BotApiClient;
};
type AttachmentFailure = "invalid" | "too_large" | "download_failed";

export class AttachmentError extends Error {
  constructor(readonly reason: AttachmentFailure) {
    super(`Discord attachment rejected: ${reason}`);
  }
}

function discordCdnUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AttachmentError("invalid");
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== "cdn.discordapp.com" ||
    (url.port !== "" && url.port !== "443") ||
    url.username ||
    url.password
  )
    throw new AttachmentError("invalid");
  return url.href;
}

export async function downloadDiscordAttachment(
  attachment: CommandAttachment,
  fetcher: typeof fetch = fetch,
  maxBytes = MAX_UPLOAD_BYTES,
  timeoutMs = 5000,
): Promise<Uint8Array> {
  if (!Number.isSafeInteger(attachment.size) || attachment.size <= 0) throw new AttachmentError("invalid");
  if (attachment.size > maxBytes) throw new AttachmentError("too_large");
  const url = discordCdnUrl(attachment.url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const response = await fetcher(url, { redirect: "error", signal: controller.signal });
    if (!response.ok || !response.body) throw new AttachmentError("download_failed");
    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) throw new AttachmentError("too_large");
    reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      total += next.value.byteLength;
      if (total > maxBytes) throw new AttachmentError("too_large");
      chunks.push(next.value);
    }
    if (total === 0) throw new AttachmentError("invalid");
    return Buffer.concat(chunks, total);
  } catch (error) {
    if (error instanceof AttachmentError) throw error;
    throw new AttachmentError("download_failed");
  } finally {
    clearTimeout(timer);
    controller.abort();
    if (reader) {
      void reader.cancel().catch(() => {});
      try {
        reader.releaseLock();
      } catch {
        /* The aborted read may still be settling. */
      }
    }
  }
}

function attachmentName(attachment: CommandAttachment | undefined, explicitName?: string): string {
  if (!attachment?.name || !attachment.name.toLowerCase().endsWith(".mp3")) throw new AttachmentError("invalid");
  const name = explicitName ?? attachment.name.slice(0, -4);
  if (!/^[a-z0-9]{1,15}$/.test(name)) throw new AttachmentError("invalid");
  return name;
}

function attachmentMessage(error: AttachmentError): string {
  switch (error.reason) {
    case "too_large":
      return "The first attachment exceeds the 3 MB upload limit.";
    case "download_failed":
      return "The attachment could not be downloaded from Discord. Try again later.";
    default:
      return "Attach an MP3 file with a valid track name, or use upload!name <track>.";
  }
}

export async function uploadTrack(context: UploadContext, fetcher: typeof fetch = fetch): Promise<string> {
  const attachment = context.attachments?.[0];
  if (!attachment) return "Attach an MP3 file to upload.";

  let name: string;
  try {
    name = attachmentName(attachment, context.args.tokens[1]);
  } catch (error) {
    if (error instanceof AttachmentError) return attachmentMessage(error);
    throw error;
  }
  if (!Number.isSafeInteger(attachment.size) || attachment.size <= 0)
    return "The first attachment is empty or invalid.";
  if (attachment.size > MAX_UPLOAD_BYTES) return attachmentMessage(new AttachmentError("too_large"));

  let bytes: Uint8Array;
  try {
    bytes = await downloadDiscordAttachment(attachment, fetcher);
  } catch (error) {
    if (error instanceof AttachmentError) return attachmentMessage(error);
    throw error;
  }

  const formData = new FormData();
  formData.set("name", name);
  formData.set("file", new Blob([new Uint8Array(bytes)], { type: "audio/mpeg" }), `${name}.mp3`);
  let track: z.infer<typeof trackSchema>;
  try {
    track = await context.api.request(context.authorDiscordId, "/v1/tracks", {
      method: "POST",
      formData,
      schema: trackSchema,
    });
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 409) return `A clip named '${name}' already exists.`;
    if (error instanceof ApiClientError && error.status === 400)
      return `The API rejected '${name}'. Upload a valid MP3 shorter than 15 seconds.`;
    if (error instanceof ApiClientError && error.status === 413)
      return "The first attachment exceeds the API upload limit.";
    throw error;
  }

  return `Uploaded clip '${track.name}' (${track.duration.toFixed(2)}s). To add it to a playlist, use ${context.prefix ?? ""}playlist${context.postfix ?? ""}!add <playlist> ${track.name}.`;
}

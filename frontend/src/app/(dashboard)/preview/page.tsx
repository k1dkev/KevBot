"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-browser-client";

export default function PreviewPage() {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<"preview" | "upload" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);

  useEffect(() => () => active.current?.abort(), []);
  useEffect(
    () => () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    },
    [audioUrl],
  );

  async function preview() {
    if (!file || busy) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy("preview");
    setError(null);
    setAudioUrl(null);
    try {
      const bytes = await api.audio.normalize(file, controller.signal);
      if (!controller.signal.aborted)
        setAudioUrl(URL.createObjectURL(new Blob([bytes as BlobPart], { type: "audio/mpeg" })));
    } catch {
      if (!controller.signal.aborted)
        setError("Could not normalize this file. Check that it is a valid MP3 and try again.");
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(null);
      }
    }
  }

  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    if (!/^[a-z0-9]{1,15}$/.test(name)) {
      setError("Use 1–15 lowercase letters or numbers for the track name.");
      return;
    }
    const form = event.currentTarget;
    setBusy("upload");
    setError(null);
    setSuccess(null);
    try {
      const track = await api.tracks.upload(file, name);
      setSuccess(`Uploaded ${track.name} to the library.`);
      setAudioUrl(null);
      setFile(null);
      setName("");
      form.reset();
    } catch (err) {
      if (err instanceof ApiError && err.outcomeUnknown)
        setError("The upload result is unknown. Check your uploads before trying again to avoid a duplicate.");
      else if (err instanceof ApiError && err.status === 409)
        setError("A track with that name already exists. Choose another name.");
      else if (err instanceof ApiError && err.status === 413) setError("This file is too large to upload.");
      else setError("Could not upload this track. Check the name and audio file, then try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="max-w-xl space-y-5 p-6">
      <h1 className="text-2xl font-semibold">Upload audio</h1>
      <p>Choose an MP3 and preview its normalized audio before adding it to the library.</p>
      <form onSubmit={upload} className="space-y-5">
        <label className="block space-y-2">
          <span className="block">MP3 file</span>
          <input
            type="file"
            accept=".mp3,audio/mpeg"
            disabled={busy === "upload"}
            onChange={(event) => {
              active.current?.abort();
              active.current = null;
              setBusy(null);
              setAudioUrl(null);
              setError(null);
              setSuccess(null);
              setFile(event.target.files?.[0] ?? null);
            }}
          />
        </label>
        <label className="block space-y-2">
          <span className="block">Track name</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={busy === "upload"}
            maxLength={15}
            className="w-full rounded border bg-transparent px-3 py-2"
            aria-describedby="track-name-help"
          />
        </label>
        <p id="track-name-help" className="text-sm text-muted-foreground">
          Use up to 15 lowercase letters or numbers.
        </p>
        <div className="flex gap-3">
          <button
            type="button"
            disabled={!file || !!busy}
            onClick={preview}
            className="rounded border px-4 py-2 disabled:opacity-50"
          >
            {busy === "preview" ? "Normalizing…" : "Preview"}
          </button>
          <button
            type="submit"
            disabled={!file || !name || !!busy}
            className="rounded border px-4 py-2 disabled:opacity-50"
          >
            {busy === "upload" ? "Uploading…" : "Upload"}
          </button>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      {success && (
        <p role="status">
          {success}{" "}
          <Link href="/myuploads" className="underline">
            View my uploads
          </Link>
        </p>
      )}
      {audioUrl && (
        <audio controls src={audioUrl}>
          Your browser cannot play this audio.
        </audio>
      )}
    </div>
  );
}

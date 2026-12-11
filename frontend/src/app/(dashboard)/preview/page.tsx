"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-browser-client";

export default function PreviewPage() {
  const [file, setFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    setBusy(true);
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
        setBusy(false);
      }
    }
  }

  return (
    <div className="max-w-xl space-y-5">
      <h1 className="text-2xl font-semibold">Preview normalized audio</h1>
      <p>Choose an MP3 to hear how it sounds after normalization. Previewing does not add it to the library.</p>
      <label className="block space-y-2">
        <span className="block">MP3 file</span>
        <input
          type="file"
          accept=".mp3,audio/mpeg"
          onChange={(event) => {
            active.current?.abort();
            active.current = null;
            setBusy(false);
            setAudioUrl(null);
            setError(null);
            setFile(event.target.files?.[0] ?? null);
          }}
        />
      </label>
      <button
        type="button"
        disabled={!file || busy}
        onClick={preview}
        className="rounded border px-4 py-2 disabled:opacity-50"
      >
        {busy ? "Normalizing…" : "Preview"}
      </button>
      {error && <p role="alert">{error}</p>}
      {audioUrl && (
        <audio controls src={audioUrl}>
          Your browser cannot play this audio.
        </audio>
      )}
    </div>
  );
}

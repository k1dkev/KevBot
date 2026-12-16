"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-browser-client";

function suggestedName(filename: string): string {
  return filename
    .replace(/\.mp3$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 15);
}

export default function UploadPage() {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<"preview" | "upload" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const active = useRef<AbortController | null>(null);
  const uploading = useRef(false);

  useEffect(() => () => active.current?.abort(), []);
  useEffect(
    () => () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    },
    [audioUrl],
  );

  async function normalize(selected: File) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setAudioUrl(null);
    setError(null);
    setBusy("preview");
    try {
      const bytes = await api.audio.normalize(selected, controller.signal);
      if (!controller.signal.aborted && active.current === controller)
        setAudioUrl(URL.createObjectURL(new Blob([bytes as BlobPart], { type: "audio/mpeg" })));
    } catch {
      if (!controller.signal.aborted && active.current === controller)
        setError("Could not prepare a preview. Check that this is a valid MP3 and try again.");
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(null);
      }
    }
  }

  function chooseFile(files: FileList | File[]) {
    if (uploading.current) return;
    active.current?.abort();
    active.current = null;
    setAudioUrl(null);
    setFile(null);
    setName("");
    setError(null);
    setSuccess(null);
    setBusy(null);
    if (files.length !== 1 || !/\.mp3$/i.test(files[0]?.name ?? "")) {
      setError("Choose one MP3 file.");
      return;
    }
    const source = files[0];
    // The API accepts the .mp3 extension in lowercase.
    const selected = new File([source], source.name.replace(/\.mp3$/i, ".mp3"), {
      type: source.type || "audio/mpeg",
      lastModified: source.lastModified,
    });
    setFile(selected);
    setName(suggestedName(selected.name));
    void normalize(selected);
  }

  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !audioUrl || busy || uploading.current) return;
    if (!/^[a-z0-9]{1,15}$/.test(name)) {
      setError("Use 1–15 lowercase letters or numbers for the track name.");
      return;
    }
    uploading.current = true;
    setBusy("upload");
    setError(null);
    setSuccess(null);
    try {
      const track = await api.tracks.upload(file, name);
      setSuccess(`Uploaded ${track.name} to the library.`);
      setAudioUrl(null);
      setFile(null);
      setName("");
    } catch (err) {
      if (err instanceof ApiError && err.outcomeUnknown)
        setError("The upload result is unknown. Check your uploads before trying again to avoid a duplicate.");
      else if (err instanceof ApiError && err.status === 409)
        setError("A track with that name already exists. Choose another name.");
      else if (err instanceof ApiError && err.status === 413) setError("This file is too large to upload.");
      else setError("Could not upload this track. Check the name and audio file, then try again.");
    } finally {
      uploading.current = false;
      setBusy(null);
    }
  }

  return (
    <div className="max-w-xl space-y-5 p-6">
      <h1 className="text-2xl font-semibold">Upload audio</h1>
      <p>Choose an MP3 to hear its normalized preview before adding it to the library.</p>
      <form onSubmit={upload} className="space-y-5">
        <label
          className={`block cursor-pointer rounded border border-dashed p-6 focus-within:ring-2 focus-within:ring-primary ${dragging ? "border-primary bg-muted" : ""} ${busy === "upload" ? "opacity-50" : ""}`}
          onDragOver={(event) => {
            event.preventDefault();
            if (!uploading.current) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            if (!uploading.current) chooseFile(event.dataTransfer.files);
          }}
        >
          <span className="block font-medium">Drag and drop an MP3 here, or choose a file</span>
          <input
            className="sr-only"
            type="file"
            accept=".mp3,audio/mpeg"
            aria-label="MP3 file"
            disabled={busy === "upload"}
            onChange={(event) => {
              if (event.currentTarget.files?.length) chooseFile(event.currentTarget.files);
              event.currentTarget.value = "";
            }}
          />
          {file && <span className="mt-2 block text-sm">Selected: {file.name}</span>}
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
          Up to 15 lowercase letters or numbers. Other filename characters are removed.
        </p>
        <div className="space-y-2" aria-live="polite">
          <h2 className="font-medium">Normalized preview</h2>
          {busy === "preview" && <p>Preparing preview…</p>}
          {audioUrl && (
            <audio controls src={audioUrl}>
              Your browser cannot play this audio.
            </audio>
          )}
          {!file && <p className="text-sm text-muted-foreground">Choose a file to prepare a preview.</p>}
          {file && !audioUrl && busy !== "preview" && busy !== "upload" && (
            <button type="button" onClick={() => void normalize(file)} className="rounded border px-4 py-2">
              Try again
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {success && (
          <p role="status">
            {success}{" "}
            <Link href="/myuploads" className="underline">
              View my uploads
            </Link>
          </p>
        )}
        <button
          type="submit"
          disabled={!file || !name || !audioUrl || !!busy}
          className="rounded border px-4 py-2 disabled:opacity-50"
        >
          {busy === "upload" ? "Uploading…" : "Upload"}
        </button>
      </form>
    </div>
  );
}

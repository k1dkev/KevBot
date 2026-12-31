"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-browser-client";
import { useAuth } from "@/lib/contexts/auth-context";
import type { ApiTrack } from "@/lib/types";

const PAGE_SIZE = 25;

export default function ManageTracksPage() {
  const { user } = useAuth();
  const [tracks, setTracks] = useState<ApiTrack[]>([]);
  const [offset, setOffset] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [ownOnly, setOwnOnly] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [name, setName] = useState("");

  const load = useCallback(async () => {
    const page = await api.tracks.fetch({
      limit: PAGE_SIZE,
      offset,
      include_deleted: includeDeleted,
      ...(ownOnly && user ? { user_id: user.id } : {}),
    });
    setTracks(page.data);
    setHasNext(page.pagination.hasNext);
  }, [offset, includeDeleted, ownOnly, user]);
  useEffect(() => {
    let active = true;
    void load().catch(() => {
      if (active) setError("Could not load tracks.");
    });
    return () => {
      active = false;
    };
  }, [load]);

  async function perform(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      setEditing(null);
      await load();
    } catch (error) {
      setError(
        error instanceof ApiError && error.status === 403
          ? "You do not have permission to change this track."
          : "Could not complete the action. Check the name and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function download(track: ApiTrack) {
    await perform(async () => {
      const bytes = await api.tracks.download(track.id);
      const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes).buffer], { type: "audio/mpeg" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${track.name}.mp3`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  return (
    <main className="space-y-4 p-4">
      <h1 className="text-2xl font-semibold">Manage tracks</h1>
      <p>Track names use lowercase letters and numbers, up to 15 characters.</p>
      <p>
        Owners can manage their tracks; moderators can rename or delete other tracks. Owners and admins can restore
        them.
      </p>
      <div className="flex gap-4">
        <label>
          <input
            type="checkbox"
            checked={ownOnly}
            onChange={(event) => {
              setOwnOnly(event.target.checked);
              setOffset(0);
            }}
          />{" "}
          My uploads only
        </label>
        <label>
          <input
            type="checkbox"
            checked={includeDeleted}
            onChange={(event) => {
              setIncludeDeleted(event.target.checked);
              setOffset(0);
            }}
          />{" "}
          Include deleted
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      <ul className="space-y-3">
        {tracks.map((track) => (
          <li key={track.id} className="rounded border p-3">
            <div>
              <strong>{track.name}</strong>
              {track.deleted_at && " (deleted)"}
              {track.user_id === user?.id && " · yours"}
            </div>
            {editing === track.id ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void perform(() =>
                    track.deleted_at ? api.tracks.restore(track.id, name) : api.tracks.rename(track.id, name),
                  );
                }}
                className="flex gap-2"
              >
                <label>
                  Track name{" "}
                  <input
                    value={name}
                    maxLength={15}
                    pattern="[a-z0-9]+"
                    onChange={(event) => setName(event.target.value)}
                    required
                  />
                </label>
                <button type="submit" disabled={busy}>
                  {track.deleted_at ? "Restore" : "Save"}
                </button>
                <button type="button" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              </form>
            ) : (
              <div className="flex gap-3">
                {!track.deleted_at && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setEditing(track.id);
                        setName(track.name);
                      }}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(`Delete ${track.name}?`)) void perform(() => api.tracks.delete(track.id));
                      }}
                    >
                      Delete
                    </button>
                    <button type="button" disabled={busy} onClick={() => void download(track)}>
                      Download
                    </button>
                  </>
                )}
                {track.deleted_at && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setEditing(track.id);
                      setName(track.name);
                    }}
                  >
                    Restore
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {!tracks.length && <p>No tracks found.</p>}
      <div className="flex gap-4">
        <button type="button" disabled={!offset || busy} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>
          Previous
        </button>
        <button type="button" disabled={!hasNext || busy} onClick={() => setOffset(offset + PAGE_SIZE)}>
          Next
        </button>
      </div>
    </main>
  );
}

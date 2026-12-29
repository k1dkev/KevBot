"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-browser-client";
import { useAuth } from "@/lib/contexts/auth-context";
import type { ApiPlaylist, ApiTrack, UnifiedSearchResultTrack } from "@/lib/types";

export default function ManagePlaylistsPage() {
  const { user } = useAuth();
  const [playlists, setPlaylists] = useState<ApiPlaylist[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [tracks, setTracks] = useState<ApiTrack[]>([]);
  const [results, setResults] = useState<UnifiedSearchResultTrack[]>([]);
  const [query, setQuery] = useState("");
  const [newName, setNewName] = useState("");
  const [editName, setEditName] = useState("");
  const [editing, setEditing] = useState(false);
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [ownOnly, setOwnOnly] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = playlists.find((playlist) => playlist.id === selected);
  const loadPlaylists = useCallback(
    async () => setPlaylists(await api.playlists.fetch({ include_deleted: includeDeleted })),
    [includeDeleted],
  );
  const loadTracks = useCallback(async (id: number) => setTracks(await api.playlists.tracks(id)), []);
  useEffect(() => {
    void loadPlaylists().catch(() => setError("Could not load playlists."));
  }, [loadPlaylists]);
  const activePlaylistId = current && !current.deleted_at ? current.id : null;
  useEffect(() => {
    if (!activePlaylistId) {
      setTracks([]);
      return;
    }
    let active = true;
    setTracks([]);
    void api.playlists
      .tracks(activePlaylistId)
      .then((items) => {
        if (active) setTracks(items);
      })
      .catch(() => {
        if (active) setError("Could not load playlist tracks.");
      });
    return () => {
      active = false;
    };
  }, [activePlaylistId]);

  async function perform(action: () => Promise<unknown>, reloadTracks = false) {
    setBusy(true);
    setError("");
    try {
      await action();
      await loadPlaylists();
      if (reloadTracks && selected) await loadTracks(selected);
    } catch (error) {
      setError(
        error instanceof ApiError && error.status === 403
          ? "You do not have permission for that action."
          : "Could not complete the action. Check the name and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function search(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      const page = await api.search.unified({ type: "tracks", q: query, limit: 20 });
      setResults(page.data.filter((item): item is UnifiedSearchResultTrack => item.type === "track"));
    } catch {
      setError("Could not search tracks.");
    }
  }
  const visible = ownOnly ? playlists.filter((playlist) => playlist.user_id === user?.id) : playlists;
  return (
    <main className="space-y-4 p-4">
      <h1 className="text-2xl font-semibold">Manage playlists</h1>
      <p>Playlist names use lowercase letters and numbers, up to 45 characters.</p>
      <p>
        Anyone can add tracks. Owners can rename and restore; owners and moderators can delete playlists or remove
        tracks.
      </p>
      {error && <p role="alert">{error}</p>}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void perform(async () => {
            const playlist = await api.playlists.create(newName);
            setSelected(playlist.id);
            setNewName("");
          });
        }}
      >
        <label>
          New playlist{" "}
          <input
            value={newName}
            maxLength={45}
            pattern="[a-z0-9]+"
            required
            onChange={(event) => setNewName(event.target.value)}
          />
        </label>
        <button disabled={busy}>Create</button>
      </form>
      <div className="flex gap-4">
        <label>
          <input type="checkbox" checked={ownOnly} onChange={(event) => setOwnOnly(event.target.checked)} /> My
          playlists only
        </label>
        <label>
          <input
            type="checkbox"
            checked={includeDeleted}
            onChange={(event) => setIncludeDeleted(event.target.checked)}
          />{" "}
          Include deleted
        </label>
      </div>
      <label>
        Playlist{" "}
        <select
          value={selected ?? ""}
          onChange={(event) => {
            setSelected(event.target.value ? Number(event.target.value) : null);
            setEditing(false);
            setResults([]);
          }}
        >
          <option value="">Select a playlist</option>
          {visible.map((playlist) => (
            <option key={playlist.id} value={playlist.id}>
              {playlist.name}
              {playlist.deleted_at ? " (deleted)" : ""}
            </option>
          ))}
        </select>
      </label>
      {current && (
        <section className="space-y-3 rounded border p-3">
          <h2 className="text-xl font-semibold">
            {current.name}
            {current.deleted_at && " (deleted)"}
          </h2>
          {editing ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void perform(async () => {
                  if (current.deleted_at) await api.playlists.restore(current.id, editName);
                  else await api.playlists.rename(current.id, editName);
                  setEditing(false);
                }, true);
              }}
            >
              <label>
                Playlist name{" "}
                <input
                  value={editName}
                  maxLength={45}
                  pattern="[a-z0-9]+"
                  required
                  onChange={(event) => setEditName(event.target.value)}
                />
              </label>{" "}
              <button disabled={busy}>{current.deleted_at ? "Restore" : "Save"}</button>{" "}
              <button type="button" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </form>
          ) : (
            <div className="flex gap-3">
              <button
                disabled={busy}
                onClick={() => {
                  setEditName(current.name);
                  setEditing(true);
                }}
              >
                {current.deleted_at ? "Restore" : "Rename"}
              </button>
              {!current.deleted_at && (
                <button
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(`Delete ${current.name}? Its tracks will remain available.`))
                      void perform(() => api.playlists.delete(current.id));
                  }}
                >
                  Delete
                </button>
              )}
            </div>
          )}
          {!current.deleted_at && (
            <>
              <h3>Tracks</h3>
              {tracks.length ? (
                <ul>
                  {tracks.map((track) => (
                    <li key={track.id}>
                      {track.name}{" "}
                      <button
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm(`Remove ${track.name} from ${current.name}?`))
                            void perform(() => api.playlists.removeTracks(current.id, [track.id]), true);
                        }}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No tracks in this playlist.</p>
              )}
              <form onSubmit={search}>
                <label>
                  Find a track <input value={query} onChange={(event) => setQuery(event.target.value)} required />
                </label>{" "}
                <button>Search</button>
              </form>
              <ul>
                {results.map((track) => (
                  <li key={track.id}>
                    {track.name}{" "}
                    <button
                      disabled={busy}
                      onClick={() => void perform(() => api.playlists.addTracks(current.id, [track.id]), true)}
                    >
                      Add
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </main>
  );
}

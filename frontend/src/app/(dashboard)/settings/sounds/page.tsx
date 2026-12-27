"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api-browser-client";
import { useAuth } from "@/lib/contexts/auth-context";
import type { UnifiedSearchResultPlaylist, UnifiedSearchResultTrack } from "@/lib/types";

type Choice = { id: number; name: string; kind: "track" | "playlist" };

function SoundSetting({ label, userId }: { label: "greeting" | "farewell"; userId: number }) {
  const [current, setCurrent] = useState<Choice | null>(null);
  const [kind, setKind] = useState<"track" | "playlist">("track");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Choice[]>([]);
  const [selected, setSelected] = useState<Choice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      const setting = label === "greeting" ? await api.users.greeting(userId) : await api.users.farewell(userId);
      const trackId = "greeting_track_id" in setting ? setting.greeting_track_id : setting.farewell_track_id;
      const playlistId =
        "greeting_playlist_id" in setting ? setting.greeting_playlist_id : setting.farewell_playlist_id;
      let choice: Choice | null = null;
      if (trackId) {
        const track = await api.tracks.get(trackId).catch(() => null);
        choice = { id: trackId, name: track?.name ?? `Unavailable track #${trackId}`, kind: "track" };
      } else if (playlistId) {
        const playlist = await api.playlists.get(playlistId).catch(() => null);
        choice = { id: playlistId, name: playlist?.name ?? `Unavailable playlist #${playlistId}`, kind: "playlist" };
      }
      if (active) setCurrent(choice);
    })().catch(() => {
      if (active) setError(`Could not load your ${label}.`);
    });
    return () => {
      active = false;
    };
  }, [label, userId]);

  async function search(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSelected(null);
    try {
      const response = await api.search.unified({
        q: query,
        type: kind === "track" ? "tracks" : "playlists",
        limit: 20,
      });
      setResults(
        response.data
          .filter(
            (item): item is UnifiedSearchResultTrack | UnifiedSearchResultPlaylist =>
              item.type === kind && !item.deleted_at,
          )
          .map((item) => ({ id: item.id, name: item.name, kind })),
      );
    } catch {
      setError("Could not search the library.");
    }
  }
  async function save(choice: Choice | null) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const track = choice?.kind === "track" ? choice.id : null;
      const playlist = choice?.kind === "playlist" ? choice.id : null;
      if (label === "greeting") await api.users.setGreeting(track, playlist);
      else await api.users.setFarewell(track, playlist);
      setCurrent(choice);
      setSelected(null);
      setMessage(choice ? `Your ${label} was updated.` : `Your ${label} was cleared.`);
    } catch {
      setError(
        label === "farewell"
          ? "Could not save. Farewell tracks must be under four seconds, and playlists must be nonempty with only eligible tracks."
          : "Could not save. Check that the selection is available, nonempty if a playlist, and meets any greeting duration limit.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-3 rounded border p-4">
      <h2 className="text-xl font-semibold">{label === "greeting" ? "Greeting" : "Farewell"}</h2>
      <p>Current: {current ? `${current.name} (${current.kind})` : "None"}</p>
      {label === "farewell" && <p>Farewell tracks must be shorter than four seconds.</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <form onSubmit={search} className="flex gap-2">
        <label>
          Type{" "}
          <select
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as "track" | "playlist");
              setResults([]);
              setSelected(null);
            }}
          >
            <option value="track">Track</option>
            <option value="playlist">Playlist</option>
          </select>
        </label>
        <label>
          Search <input value={query} onChange={(event) => setQuery(event.target.value)} required />
        </label>
        <button>Search</button>
      </form>
      <ul>
        {results.map((item) => (
          <li key={`${item.kind}-${item.id}`}>
            <label>
              <input
                type="radio"
                name={`${label}-choice`}
                checked={selected?.id === item.id && selected.kind === item.kind}
                onChange={() => setSelected(item)}
              />{" "}
              {item.name}
            </label>
          </li>
        ))}
      </ul>
      <div className="flex gap-3">
        <button type="button" disabled={!selected || busy} onClick={() => void save(selected)}>
          Set {label}
        </button>
        <button type="button" disabled={!current || busy} onClick={() => void save(null)}>
          Clear {label}
        </button>
      </div>
    </section>
  );
}

export default function SoundSettingsPage() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <main className="space-y-4 p-4">
      <h1 className="text-2xl font-semibold">Greeting and farewell</h1>
      <SoundSetting label="greeting" userId={user.id} />
      <SoundSetting label="farewell" userId={user.id} />
    </main>
  );
}

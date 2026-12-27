"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-browser-client";
import { useMusicPlayer } from "@/lib/contexts/music-player-context";
import type { ApiTrack } from "@/lib/types";

type PlayEvent = {
  event_id: number;
  track_id: number;
  name: string | null;
  played_at: string;
  origin: "discord_bot" | "user_session" | "unknown";
  playable: boolean;
};
type PlayHistory = { kind: "play_events"; data: PlayEvent[] };

function date(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toLocaleString();
}

export default function HomePage() {
  const [uploads, setUploads] = useState<ApiTrack[] | null>(null);
  const [plays, setPlays] = useState<PlayEvent[] | null>(null);
  const [uploadsError, setUploadsError] = useState(false);
  const [playsError, setPlaysError] = useState(false);
  const [playError, setPlayError] = useState("");
  const playRequest = useRef(0);
  const { playTrack } = useMusicPlayer();

  useEffect(() => {
    let active = true;
    void api.tracks
      .fetch({ limit: 5 })
      .then((page) => {
        if (active) setUploads(page.data);
      })
      .catch(() => {
        if (active) setUploadsError(true);
      });
    void api
      .fetch<PlayHistory>("/v1/library/pools", undefined, { source: "play_history", limit: 5 })
      .then((history) => {
        if (active) setPlays(history.data);
      })
      .catch(() => {
        if (active) setPlaysError(true);
      });
    return () => {
      active = false;
    };
  }, []);
  async function play(id: number) {
    const request = ++playRequest.current;
    setPlayError("");
    try {
      const track = await api.tracks.get(id);
      if (request === playRequest.current) playTrack(track);
    } catch {
      if (request === playRequest.current) setPlayError("Could not load that track.");
    }
  }
  return (
    <main className="space-y-6 p-4">
      <h1 className="text-2xl font-semibold">Welcome to KevBot</h1>
      {playError && <p role="alert">{playError}</p>}
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Recent uploads</h2>
        {uploadsError ? (
          <p role="alert">Could not load recent uploads.</p>
        ) : uploads === null ? (
          <p>Loading uploads…</p>
        ) : uploads.length === 0 ? (
          <p>No uploads yet.</p>
        ) : (
          <ul>
            {uploads.map((track) => (
              <li key={track.id} className="flex items-center gap-3 py-1">
                <button onClick={() => playTrack(track)} aria-label={`Play ${track.name}`}>
                  ▶
                </button>
                <span>{track.name}</span>
                <time dateTime={track.created_at}>{date(track.created_at)}</time>
              </li>
            ))}
          </ul>
        )}
        <Link href="/search?type=tracks">Browse tracks</Link>
      </section>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Recent plays</h2>
        {playsError ? (
          <p role="alert">Could not load recent plays.</p>
        ) : plays === null ? (
          <p>Loading plays…</p>
        ) : plays.length === 0 ? (
          <p>No plays yet.</p>
        ) : (
          <ul>
            {plays.map((event) => (
              <li key={event.event_id} className="flex items-center gap-3 py-1">
                <button
                  disabled={!event.playable}
                  onClick={() => void play(event.track_id)}
                  aria-label={`Play ${event.name ?? "unavailable track"}`}
                >
                  ▶
                </button>
                <span>{event.name ?? "Unavailable track"}</span>
                <time dateTime={event.played_at}>{date(event.played_at)}</time>
                <span>
                  {event.origin === "discord_bot"
                    ? "Discord"
                    : event.origin === "user_session"
                      ? "User session"
                      : "Unknown source"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

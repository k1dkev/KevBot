"use client";

import { use } from "react";
import { notFound } from "next/navigation";
import { api } from "@/lib/api-browser-client";
import { useAuthenticatedResource } from "@/lib/hooks/useAuthenticatedResource";
import PlaylistPageClient from "./playlist-page-client";

const loadPlaylist = (id: string) => api.playlists.get(id);

export default function PlaylistPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { value: playlist, error } = useAuthenticatedResource(id, loadPlaylist);
  if (error === "not_found") notFound();
  if (error) return <p role="alert">Could not load this playlist.</p>;
  if (!playlist) return <p>Loading playlist…</p>;
  return (
    <div className="kb-view">
      <PlaylistPageClient playlist={playlist} />
    </div>
  );
}

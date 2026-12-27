"use client";

import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { ApiTrack } from "@/lib/types";
import { api } from "@/lib/api-browser-client";
import { logger } from "@/lib/logging/browser";

const log = logger.child({ component: "playback" });

interface MusicPlayerState {
  currentTrack: ApiTrack | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isLoading: boolean;
}

interface MusicPlayerActions {
  playTrack: (track: ApiTrack) => void;
  playPlaylist: (tracks: ApiTrack[], playlistId: number) => void;
  pauseTrack: () => void;
  resumeTrack: () => void;
  seekTo: (time: number) => void;
  setVolume: (volume: number) => void;
  togglePlayPause: () => void;
}

type MusicPlayerContextType = MusicPlayerState & MusicPlayerActions;

const MusicPlayerContext = createContext<MusicPlayerContextType | undefined>(undefined);

export function useMusicPlayer() {
  const context = useContext(MusicPlayerContext);
  if (!context) {
    throw new Error("useMusicPlayer must be used within a MusicPlayerProvider");
  }
  return context;
}

interface MusicPlayerProviderProps {
  children: React.ReactNode;
}

export function MusicPlayerProvider({ children }: MusicPlayerProviderProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const queueRef = useRef<{ tracks: ApiTrack[]; index: number; playlist: { id: number; sessionId: string } } | null>(
    null,
  );
  const startTrackRef = useRef<(track: ApiTrack) => void>(() => {});
  const startRequestRef = useRef(0);
  const pendingPlayRef = useRef<{
    trackId: number;
    eventId: string;
    reported: boolean;
    playlist?: { id: number; sessionId: string };
  } | null>(null);
  const [state, setState] = useState<MusicPlayerState>({
    currentTrack: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    volume: 0.75,
    isLoading: false,
  });

  // Initialize audio element
  useEffect(() => {
    const audio = new Audio();
    audio.preload = "metadata";
    audio.crossOrigin = "use-credentials";
    audioRef.current = audio;

    const updateTime = () => {
      setState((prev) => ({ ...prev, currentTime: audio.currentTime }));
    };

    const updateDuration = () => {
      setState((prev) => ({ ...prev, duration: audio.duration || 0 }));
    };

    const handleLoadStart = () => {
      setState((prev) => ({ ...prev, isLoading: true }));
    };

    const handleCanPlay = () => {
      setState((prev) => ({ ...prev, isLoading: false }));
    };

    const handlePlay = () => {
      setState((prev) => ({ ...prev, isPlaying: true }));
    };

    const handlePlaying = () => {
      const play = pendingPlayRef.current;
      if (!play || play.reported) return;
      play.reported = true;
      void api.plays
        .report(play.trackId, play.eventId, play.playlist)
        .catch((err) => log.warn({ err, trackId: play.trackId }, "playback.report.failed"));
    };

    const handlePause = () => {
      setState((prev) => ({ ...prev, isPlaying: false }));
    };

    const handleEnded = () => {
      const queue = queueRef.current;
      if (queue && queue.index + 1 < queue.tracks.length) {
        queue.index += 1;
        startTrackRef.current(queue.tracks[queue.index]);
        return;
      }
      queueRef.current = null;
      setState((prev) => ({ ...prev, isPlaying: false, currentTime: 0 }));
    };

    const handleError = () => {
      log.error({ mediaErrorCode: audio.error?.code }, "playback.audio.failed");
      setState((prev) => ({ ...prev, isLoading: false, isPlaying: false }));
    };

    // Event listeners
    audio.addEventListener("timeupdate", updateTime);
    audio.addEventListener("durationchange", updateDuration);
    audio.addEventListener("loadstart", handleLoadStart);
    audio.addEventListener("canplay", handleCanPlay);
    audio.addEventListener("play", handlePlay);
    audio.addEventListener("playing", handlePlaying);
    audio.addEventListener("pause", handlePause);
    audio.addEventListener("ended", handleEnded);
    audio.addEventListener("error", handleError);

    return () => {
      audio.removeEventListener("timeupdate", updateTime);
      audio.removeEventListener("durationchange", updateDuration);
      audio.removeEventListener("loadstart", handleLoadStart);
      audio.removeEventListener("canplay", handleCanPlay);
      audio.removeEventListener("play", handlePlay);
      audio.removeEventListener("playing", handlePlaying);
      audio.removeEventListener("pause", handlePause);
      audio.removeEventListener("ended", handleEnded);
      audio.removeEventListener("error", handleError);
    };
  }, []);

  // Update volume when state changes
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = state.volume;
    }
  }, [state.volume]);

  const startTrack = (track: ApiTrack) => {
    const audio = audioRef.current;
    if (!audio) return;
    const request = ++startRequestRef.current;
    audio.pause();
    const playlist = queueRef.current?.playlist;
    setState((prev) => ({ ...prev, currentTrack: track, currentTime: 0, isLoading: true }));
    void api.auth
      .ensureStreamAccess()
      .then(() => {
        if (request !== startRequestRef.current) return;
        pendingPlayRef.current = { trackId: track.id, eventId: crypto.randomUUID(), reported: false, playlist };
        audio.src = api.tracks.streamUrl(track.id);
        return audio.play();
      })
      .catch((err) => {
        if (request === startRequestRef.current) setState((prev) => ({ ...prev, isLoading: false, isPlaying: false }));
        log.warn({ err, trackId: track.id }, "playback.play.failed");
      });
  };

  startTrackRef.current = startTrack;

  const playTrack = (track: ApiTrack) => {
    queueRef.current = null;
    startTrack(track);
  };

  const playPlaylist = (tracks: ApiTrack[], playlistId: number) => {
    if (!tracks.length) return;
    queueRef.current = { tracks, index: 0, playlist: { id: playlistId, sessionId: crypto.randomUUID() } };
    startTrack(tracks[0]);
  };

  const pauseTrack = () => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
  };

  const resumeTrack = () => {
    if (audioRef.current) {
      if (audioRef.current.ended && state.currentTrack) {
        pendingPlayRef.current = { trackId: state.currentTrack.id, eventId: crypto.randomUUID(), reported: false };
      }
      const audio = audioRef.current;
      const request = startRequestRef.current;
      void api.auth
        .ensureStreamAccess()
        .then(() => {
          if (request === startRequestRef.current) return audio.play();
        })
        .catch((err) => log.warn({ err }, "playback.resume.failed"));
    }
  };

  const togglePlayPause = () => {
    if (state.isPlaying) {
      pauseTrack();
    } else if (state.currentTrack) {
      resumeTrack();
    }
  };

  const seekTo = (time: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const request = startRequestRef.current;
    void api.auth
      .ensureStreamAccess()
      .then(() => {
        if (request !== startRequestRef.current) return;
        audio.currentTime = time;
        setState((prev) => ({ ...prev, currentTime: time }));
      })
      .catch((err) => log.warn({ err }, "playback.seek.failed"));
  };

  const setVolume = (volume: number) => {
    setState((prev) => ({ ...prev, volume }));
  };

  const contextValue: MusicPlayerContextType = {
    ...state,
    playTrack,
    playPlaylist,
    pauseTrack,
    resumeTrack,
    seekTo,
    setVolume,
    togglePlayPause,
  };

  return <MusicPlayerContext.Provider value={contextValue}>{children}</MusicPlayerContext.Provider>;
}

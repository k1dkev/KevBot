DROP TABLE playback_events;

RENAME TABLE track_plays TO track_play_events, playlist_plays TO playlist_play_sessions;

ALTER TABLE playlist_play_sessions
  RENAME COLUMN played_at TO started_at,
  ADD COLUMN session_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD UNIQUE KEY uq_playlist_session_uuid (session_id);

ALTER TABLE track_play_events
  ADD COLUMN event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN source_type VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN playlist_session_id INT NULL,
  ADD UNIQUE KEY uq_track_play_event_uuid (event_id),
  ADD CONSTRAINT fk_track_event_session FOREIGN KEY (playlist_session_id) REFERENCES playlist_play_sessions(id);

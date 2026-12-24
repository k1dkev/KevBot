-- Preserve existing event identities without guessing links to historical track plays.
RENAME TABLE playback_events TO legacy_playback_events;

ALTER TABLE playlist_plays
  ADD COLUMN session_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD UNIQUE KEY uq_playlist_plays_session (session_id);

ALTER TABLE track_plays
  ADD COLUMN event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN source_type VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN playlist_id INT NULL,
  ADD COLUMN playlist_session_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD UNIQUE KEY uq_track_plays_event (event_id),
  ADD CONSTRAINT fk_track_plays_playlist FOREIGN KEY (playlist_id) REFERENCES playlists(id),
  ADD CONSTRAINT fk_track_plays_playlist_session FOREIGN KEY (playlist_session_id) REFERENCES playlist_plays(session_id);

ALTER TABLE track_play_events
  ADD COLUMN origin ENUM('discord_bot', 'user_session', 'unknown') NOT NULL DEFAULT 'unknown';

ALTER TABLE playlist_play_sessions
  ADD COLUMN origin ENUM('discord_bot', 'user_session', 'unknown') NOT NULL DEFAULT 'unknown';

UPDATE track_play_events SET origin = 'discord_bot' WHERE event_id IS NULL;
UPDATE playlist_play_sessions SET origin = 'discord_bot' WHERE session_id IS NULL;

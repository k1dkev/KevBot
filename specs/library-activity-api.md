# Library pool and playback API

This document describes the library/activity API introduced by #175. It
deliberately replaces the legacy name-based pool convention: a playlist name is
never interpreted as a special operation, and special sources are never
represented by fake playlist names or IDs.

For the bot-facing play-kind and request/reporting flow, see
[`playback-api-proposal.md`](playback-api-proposal.md).

## Pool sources

List a source with GET /v1/library/pools and select a random track with
GET /v1/library/pools/random. Both require a source query parameter:

| source | Meaning | Extra input |
| --- | --- | --- |
| all_tracks | Every active track | — |
| playlist | Tracks in one active playlist | playlist_id (required) |
| most_played | Tracks with ordinary-play counts, highest first for listing | — |
| my_uploads | Tracks uploaded by the authenticated actor | — |
| play_history | Recent play events, preserving repeated tracks | — |
| upload_history | Recently uploaded tracks | — |

limit defaults to 25 and is capped at 100. Listing also accepts offset;
random selection applies limit as the candidate window for ranked/history
sources, then filters unplayable or over-duration tracks before sampling.
Ordinary track and playlist sources use the complete eligible set. A play
history event retains its own sampling weight, so a repeated track can appear
more than once in the candidate window.

For example:

~~~http
GET /v1/library/pools?source=playlist&playlist_id=42&limit=25
GET /v1/library/pools/random?source=play_history&limit=25&max_duration=15
~~~

A random response returns the selected track and its typed source:

~~~json
{
  "track_id": 123,
  "source": { "type": "playlist", "playlist_id": 42 }
}
~~~

For a history selection, the response also contains history_event_id.
source.type is one of the source values above. Playlist sources carry
playlist_id; the API never resolves a playlist by name in pool requests.
Use GET /v1/playlists to list playlists and the existing
GET /v1/playlists/{id}/tracks route to read a playlist directly.

Names such as all, allcats, mostplayed, and playhistory are ordinary names, not
API instructions. Playlist and track names remain subject only to their normal
length/character validation; there is no reserved-name list. The source
discriminator and playlist ID remove ambiguity without constraining the
namespace.

## Playback reporting

`POST /v1/plays/events` requires an authenticated user or delegated bot actor.
Report each started track with an `event_id` UUID reused for retries:

```json
{
  "event_id": "24b0e317-d6ed-4ed8-9ab3-c995e9c6fcad",
  "track_id": 123,
  "play_type": "random",
  "source": "playlist",
  "playlist_id": 42
}
```

`play_type` is `play`, `random`, `greeting`, `raid`, `farewell`, or `sequential`.
Random plays require a source; a playlist source requires `playlist_id`. A
playlist greeting or farewell uses `greeting` or `farewell` with that source.
Random plays, greetings, and farewells from a playlist create a one-track session.
Sequential plays require source `playlist`, `playlist_id`, and a client-generated
`playlist_session_id` UUID shared across tracks in the session. Session IDs are
not accepted for other types. Direct plays can omit the source.

The API writes one `track_play_events` row per started track and, for playlist
playback, one `playlist_play_sessions` row per session. Count updates and
history commit in one transaction. First reports return 201; exact retries
return 200; reusing an event ID or session ID inconsistently returns 409.
Imported v1 history remains unlinked where no reliable association exists.
The API cannot independently prove the sound was audible.

Track events and playlist sessions record `origin` from authentication: `discord_bot`
for a delegated bot actor and `user_session` for a user access token. A user token
can also be used by a non-browser client, so `user_session` does not prove a web
browser was used. Play-history responses include the origin. Imported v1 rows are
backfilled as `discord_bot`; pre-existing v2 rows without reliable attribution use
`unknown`. Callers cannot provide or override the origin.

## Removed name-based behavior

There is no /library/pools/{name} route. Old command words such as mostplayed,
myuploads, cats, or playhistory are not pool names in the API. Callers map any
desired command aliases to a typed source; names are never reserved or
shadowed. Playlist collection and membership operations use playlist
resources and IDs exclusively.

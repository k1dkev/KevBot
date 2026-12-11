# KevBot product requirements

KevBot is a shared library of short audio clips accessed through a website and a
Discord bot. People should be able to upload once, organize clips into playlists,
and use the same library from either client. The API owns identity, permissions,
audio processing, library data, and activity.

This document describes the product and release outcomes. The [roadmap](ROADMAP.md)
sets delivery order; GitHub issues and pull requests track implementation. Some
older parity decisions predate the updates below and need reconciliation with
these current product decisions.

## The 2.0 release

The 2.0 release includes both the website and the replacement Discord bot, backed
by the shared API and library. A bot-only beta is not the full release. Users
need to be able to use the library in both clients, with changes reflected in the
other client and meaningful errors when an operation fails.

### Website and library

- Browse and search tracks, playlists, and users, with useful pagination and
  profiles. Play tracks with pause, seeking, and volume controls.
- Upload audio, preview normalized audio without saving it, and manage tracks,
  including rename, deletion, restoration, and download as permissions allow.
- Create and manage playlists and their memberships, play a full playlist, and
  set or clear personal greetings and farewells.
- Validate names and audio, retain original and normalized audio, and clearly
  report upload failures. Show real playback activity and counts rather than
  placeholders or statistics derived from an incomplete page of results.
- Support Discord login only. A user must first interact with the bot to have an
  account; explain how to do so when an account is missing. Make administrative
  actions clear and confirm consequential actions.

### Discord bot

- Support the useful legacy capabilities, including playback, random selection,
  uploads, playlists, greetings, farewells, and voice events. The bot uses the
  API rather than direct database or storage access.
- Support configured text commands and slash commands. Text commands use an
  empty prefix in production; the beta can use a postfix, such as `p2!`.
- Use the agreed grouped command syntax. Where a major v1 form is no longer
  supported, do not execute it; provide a useful hint to the replacement when one
  exists. The [legacy inventory](specs/bot-parity.md) is useful for checking
  coverage, but its old syntax and behavior decisions are not all current.
- Allow users to start another clip while one is already playing. Verify the
  legacy behavior and agree whether the new clip overlaps or interrupts it.
- Provide a configuration flag to disable automatic voice events during the
  beta while keeping manual voice commands available.
- Support playlist greetings and farewells. An optional greeting duration limit
  is disabled by default and, if enabled, is checked when a greeting is set,
  not when it is played.

### Identity and permissions

The website uses Discord identity. The bot authenticates as a service and
identifies the Discord user performing an action; website login must not be
required before that user's bot interaction. The API enforces authorization and
role policy. Users can collaborate on playlists within those rules. Deleting a
populated playlist is supported, with an explicit confirmation in the bot;
its tracks and memberships are retained for restoration.

### Beta and production cutover

During the v2 beta, use a copy of current production data. Beta changes are
disposable and will not be saved or merged back into production. Isolate the
beta database and audio storage from the live v1 data, and disable v2 automatic
voice events when the two bots share a guild. Validate the copy and ensure beta
activity cannot change production data.

The eventual production cutover needs its own current data migration, backups,
and a rehearsed restoration and rollback plan for both database and audio
objects. Test real login and sessions, frontend and bot workflows, permissions,
voice behavior, reporting, and slash-command registration in the deployed
environment before release.

## Boundaries and open decisions

The API continues to use MySQL, Kysely, GCS, and the existing migration system
as the starting point. Public-read and anonymous-playback policy, final playback
interruption behavior, production origin and session configuration, rate limits,
and operational monitoring need review before release. Payments, automated
moderation, listening rooms, advanced analytics, audio effects, and provider
replacement are not required unless separately prioritized.

# KevBot Discord service

This service is **not release-ready**. It implements playback, playlist and
greeting/farewell commands, automatic voice events, and uploads through the shared
API. Full parity verification and the remaining release tasks are follow-up work.

## Local checks and development

Use Node.js `>=22.12.0 <23`:

```sh
npm ci
npm test
npm run dev
```

`npm test` compiles the TypeScript and runs offline command, playback, API-client,
gateway-lifecycle, redaction, and private-reply tests. `npm run dev` expects the
environment described in `.env.example` to be supplied by the shell or IDE; the
service does not load dotenv files itself. `npm run build` then
`npm run check:config` validates configuration without opening a Discord
connection. Never commit local tokens or API keys.

Required runtime settings are `DISCORD_BOT_TOKEN`, `BOT_AUTH_API_KEY`, and
`API_BASE_URL`. The remaining optional bounds, logging level and prefix are
listed in `.env.example`. The bot has no MySQL, Kysely, or GCS dependency and
must not receive database or storage credentials.

The bot and frontend install the private local `@kevbot/api-client` package from
`../packages/api-client`. The bot image uses `bot/` as its main Docker context
and the shared package as a named context. Compose and CI supply both. For a
manual production build from the repository root, run:

```sh
docker build --build-context api_client=./packages/api-client --target production -t kevbot-bot:check ./bot
```

## Compose

The bot is behind the opt-in `bot` Compose profile. From the repository root,
configure `DISCORD_BOT_TOKEN` and `BOT_AUTH_API_KEY` in the untracked local
`dev.env`, then start the normal stack with the bot profile:

```sh
docker compose --env-file dev.env -f docker-compose.dev.yml --profile bot up --build
```

The Compose adapter maps `BOT_API_BASE_URL` (default `http://api:3000`) to the
container's `API_BASE_URL`, and `BOT_LOG_LEVEL` to `LOG_LEVEL`. The bot obtains
acting-user credentials from the API; it never connects directly to MySQL or
GCS. Do not enable this profile with a production Discord token as a local test.

CI builds the production image and runs help/configuration checks with networking
disabled and synthetic values. It performs no Discord gateway login or deployment.

## Playback command selectors

Attach an MP3 to `upload!` to use its filename as the track name, or use
`upload!name <track>` to supply a valid name. Add the uploaded track to a
playlist separately with `playlist!add <playlist> <track>`.

Track management supports `track!rename <track> <new-name>` and
`track!delete <track>` (and corresponding `/track` actions). The API enforces
permissions; deletion is a soft delete.

Playlist management uses `playlist!new <playlist>`, `playlist!list`,
`playlist!add <playlist> <track> [track ...]`,
`playlist!remove <playlist> <track> [track ...]`, and
`playlist!delete <playlist> [--confirm]`. Deleting a populated playlist requires
`--confirm`; its tracks and memberships are retained for restoration. The
configured command prefix, if any, precedes `playlist`.

`pr!` picks from all active tracks; `pr!playlist memes` picks from a named
playlist. Other selections are `mostplayed`, `myuploads`, `playhistory`, and
`uploadhistory`, e.g. `pr!mostplayed --limit 10`. `list!` uses the same selections,
including `list!playlist memes`; `list!playlists` lists playlist names. Ranked
and history lengths default to 25 and are capped at 100. Track and history
results are paginated: `list! --page 2`, `list!playlist memes --page 2`, and
`list!mostplayed --limit 25 --page 2` select the second page. `--limit` controls
results per page (1–100, default 25). Slash `/list` has `page` and `limit`
options. `list!playlists` is not paginated.
Results use tables; alphabetically sorted tracks and playlists have letter
headings. `Direct plays` counts ordinary direct plays, not all playback types.
History tables show UTC timestamps and mark deleted or missing tracks.

Use `greeting!set <name>`, `greeting!get`, and `greeting!clear`; use
`farewell!set <name>`, `farewell!get`, and `farewell!clear` for farewells. Set
resolves unique track or playlist names; use `set <name> --track` or
`set <name> --playlist` to disambiguate a name collision. Farewell playlists must currently be nonempty and
contain only tracks shorter than four seconds.

Set `COMMAND_PREFIX` to an empty string for unprefixed production commands. If
unset, it defaults to `kb`.

Voice playback uses the API's bounded audio stream and reports playback only
after Discord's audio player reaches `Playing`. The voice adapter checks bot
Connect/Speak permissions, allows one active playback per guild, bounds
connection/start/finish waits, and disconnects on completion or failure.

Automatic greetings play when a human joins voice from a disconnected state;
farewells play when a human disconnects. Channel moves do not trigger either.
Playlist farewells select active tracks shorter than four seconds. Events are
skipped while playback is busy; overlapping playback is a separate release task.
Set `VOICE_EVENTS_ENABLED=false` to disable automatic greetings and farewells,
for example while v1 and v2 run together. It defaults to `true`; manual voice
commands remain available and still require the voice-state intent.

`COMMAND_PREFIX` and `COMMAND_POSTFIX` control text command names. For a beta
alongside v1, set `COMMAND_PREFIX=` and `COMMAND_POSTFIX=2`; for example,
`p2!clip` and `pr2!` target v2. The postfix defaults to empty. Slash command
names are registered independently and are not affected by these settings.

`search!<words>` searches tracks and playlists through the shared search API;
append `--type tracks` or `--type playlists` to narrow the results. Slash search
uses the same API and returns private responses.

Run `npm run register:commands` with `DISCORD_BOT_TOKEN` and
`DISCORD_APPLICATION_ID` set to register slash commands. Set `DISCORD_GUILD_ID`
for guild-scoped registration; omit it for global registration. Registration
replaces this application's command set in the selected scope.

### Release registration

The `[Bot] Register slash commands` workflow registers the selected ref using a
protected GitHub environment. Configure `DISCORD_BOT_TOKEN` as an environment
secret and `DISCORD_APPLICATION_ID` as an environment variable; for guild
registration also set `DISCORD_GUILD_ID`. Select `guild` for beta or `global`
for production, verify the selected ref, application and scope, then enter
`REGISTER`. Registration replaces the complete command set in that scope and
verifies command names and option names/types afterwards. Global propagation in
Discord may take time. This is an explicit release step: the repository does not
yet have a bot deployment workflow, so it is not automatically invoked by deploy.

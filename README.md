# KevBot

A shared audio library with an Express/TypeScript API, MySQL, GCS audio storage,
and a Next.js website. The website currently supports login, browse/search,
profiles, playlist detail and single-track playback. Web management flows and the
replacement Discord bot remain work; the legacy bot lives in `v1/`.

The frontend and replacement bot share a private local HTTP client and API types
from [`packages/api-client`](packages/api-client/README.md). Browser session
refresh and delegated bot actor credentials remain consumer-owned.

Start with the [documentation index](docs/README.md),
[product requirements](PRD.md), [architecture](ARCHITECTURE.md) and
[roadmap](ROADMAP.md). GitHub issues track delivery, rather than copied checklists.

The first usable v2 release requires full legacy bot parity. The owner accepted
the [parity contract](specs/bot-parity-decisions.md) in
[#141](https://github.com/k1dkev/KevBot/issues/141#issuecomment-6207636658);
[#169](https://github.com/k1dkev/KevBot/pull/169) records publication. Design
acceptance is separate from API/bot implementation and release verification.

## Local development

Install Docker with Compose v2, Python 3, and [`just`](https://just.systems/man/en/installation.html). Start the local Docker engine and use a checkout located where the engine can mount it. `just dataset` shows the data-management commands.

```sh
# Create and select one dataset. The two seed inputs must come from the same v1 snapshot.
just dataset create friends --seed /absolute/path/to/v1-data.sql /absolute/path/to/audio.zip
# Or create an initially empty dataset instead:
just dataset create scratch --empty

just dataset list
just dataset use friends
just up
just status
just down
```

A private GCS seed bucket can store reusable v1 snapshots. Install and authenticate the Google Cloud CLI, then use:

```sh
just dataset publish-seed gs://my-private-seeds snapshot-2024 /absolute/path/to/v1-data.sql /absolute/path/to/audio.zip
just dataset seeds gs://my-private-seeds
just dataset create friends --gcs gs://my-private-seeds/seeds/snapshot-2024
```

Each bundle contains `database.sql`, `audio.zip`, and a manifest with SHA-256 checksums under `seeds/<name>/`. Publishing never overwrites an existing object and writes the manifest last. A failed publication can leave incomplete objects that do not appear in the seed list; inspect and remove those objects explicitly before reusing that name. Downloads verify both checksums before creating Docker volumes. Keep the seed bucket private and separate from the running staging audio bucket. The SQL and archive must come from the same snapshot.

The first seed imports a copy of the v1 SQL, applies the baseline and forward migrations, checks every archive name against the database, and copies each MP3 to its ID-based object key. It does not modify the input files or invent original-audio copies. An empty dataset also receives the current schema. Setup can take a few minutes. Both database and object data persist in separate Docker volumes, including across `just down` and `just up`.

Open <http://localhost:3000/login> to sign in as an existing user in the selected dataset by Discord user ID. This local-only login does not authenticate with Discord. The bot is not started by these commands. By default `just up` reads `.env.local-stack.example`. For a real OAuth test, copy it to `.env.local-stack`, configure local Discord credentials, and select it with `just up .env.local-stack` (or provide another env-file path). Database and storage endpoints are always the isolated local services; an env file cannot redirect dataset operations to hosted data.

To customize the local ports or use real Discord OAuth, copy `.env.local-stack.example` to `.env.local-stack` and pass it to `just up .env.local-stack`. Shell environment variables take precedence over the selected file. The dataset manager generates database and service credentials and keeps database and storage endpoints local. For OAuth, enter the Discord application's client ID and client secret in the ignored file, then register `http://localhost:3000/auth/discord/callback` as an OAuth2 redirect in the Discord Developer Portal (replace 3000 if you change the frontend port). Sign in using the Discord button; the selected dataset must contain your Discord user. Never commit your client secret.

`just dataset list` discovers datasets from labeled Docker volumes on the active engine, and `*` marks the selection in the current worktree. Linked worktrees of this repository share the inventory and credentials but each remembers its own selection. Only one managed stack can run at a time; run `just down` in its worktree before switching. Docker Desktop and Colima are separate engines. Every command prints its context; change it explicitly with `DOCKER_CONTEXT=colima just dataset list` or `docker context use desktop-linux`.

`just up` checks the selected database schema against the worktree and will not silently migrate it. After reviewing the migrations and making any desired backup, use `just dataset migrate` with the stack stopped. Downgrades are not supported; use a compatible worktree or a separate dataset.

`just dataset delete <name>` refuses attached volumes and asks for the dataset name before deleting its database **and** audio volumes. `--yes` is available for explicit noninteractive use. Duplicate names are rejected, and incomplete creations remain labeled for inspection or deliberate deletion. No reset or deletion is implicit in `create`, `use`, `up`, or `down`.

Selection lives in the worktree's Git metadata. Random local credentials and initialization details live in the shared Git directory under `kevbot/datasets/`, with restricted file permissions; they are not stored in Docker labels. Volume labels are the dataset inventory. If the repository and its Git metadata are deleted, the labeled volumes remain discoverable, but their database credentials cannot be reconstructed from the labels; retain a secure backup if the local data matters. Production-derived seed data belongs only in ignored local files, never in Git.

For an optional linked worktree, use a subdirectory under the main checkout:

```sh
git worktree add .worktrees/my-change -b my-change main
```

`.worktrees/` is ignored by Git. Worktree-local selection is independent, while dataset volumes and credentials are shared by linked worktrees on the same Docker engine. A new worktree needs the updated commands before it can use them. The raw Compose files remain available for focused service development; see the component READMEs.

## Verification

Install the pinned repository formatters using
[docs/FORMATTING.md](docs/FORMATTING.md), activate `.venv-format`, then run from
the root:

```sh
npm ci
npm run format:check
npm run test:api-client
npm --prefix frontend run lint
npm --prefix frontend run test:unit
```

The [frontend runbook](frontend/README.md#checks-and-browser-smoke-tests) provides
the configured build, browser installation and `test:e2e` commands. Those checks
use synthetic fixtures. The [API runbook](api/README.md#run-tests-locally) builds
the migration/test images and runs Jest/Testcontainers against disposable MySQL;
[production smoke instructions](api/README.md#production-image-smoke-test) verify
the actual runtime image. `npm test` alone does not prepare those dependencies.

CI is configured for these checks on PRs to `main`; see the
[workflow](.github/workflows/continuos-integration.yml) and
[formatting workflow](.github/workflows/formatting.yml). Configured checks and
checks required by branch protection are different; see the
[observed repository settings](.github/REPOSITORY_SETTINGS.md).

## Contributing and releases

Use [CONTRIBUTING.md](CONTRIBUTING.md) for Conventional Commit titles, review,
merge choices and [release behavior](CONTRIBUTING.md#releases). Component versions
come from package/version files and the
[release manifest](.github/.release-please-manifest.json), rather than examples
copied into this README. Generated changelogs are release history;
[RELEASE_NOTES.md](RELEASE_NOTES.md) contains human-written highlights.

## License

ISC

# TalentScout

TalentScout is a football scouting career simulation. The supported Early Access game is **Youth Scout**: observe prospects, gather evidence, write reports, manage relationships, and live with the consequences of those judgments. Other career modes remain future scope.

The app is a client-side game built with React, Next.js static export, Zustand, and IndexedDB. Electron packages the exported game for desktop. Capacitor packages the same game for iOS and Android. Core play does not require a cloud account, Steam, or a development server.

## Prerequisites

- Node.js 22
- npm 10 (the lockfile is `package-lock.json`)
- Git

Optional, depending on what you want to run:

- Playwright Chromium, for browser regression
- Electron, already installed as a dev dependency, for the desktop shell
- Android Studio / Xcode, for native mobile packaging

On Windows PowerShell, use `npm.cmd` if the npm shim is blocked.

## Setup

Clone the repository and install the locked dependency tree:

```sh
git clone https://github.com/abmccull/talentscout.git
cd talentscout
npm ci
```

Use `npm ci` after switching branches or changing the lockfile so local installs match CI.

No environment values are required for offline play. Optional services are documented in [`.env.example`](.env.example). Copy that file to `.env.local` only when you are configuring one of those services, and never commit populated secrets.

## Run the game

Start the Next.js development server:

```sh
npm run dev
```

Open [http://localhost:3000/play](http://localhost:3000/play). `/` redirects to `/play`.

Stop the development server before a production build. Development and production share `.next`.

## Production preview

```sh
npm run build
npm start
```

The production preview serves the static export in `out` at [http://localhost:3000/play](http://localhost:3000/play). Choose another port with `npm start -- --port 3100`. This is a static export; a Next.js production server is not used. The build records the current full Git commit and package version automatically.

## Desktop

Local Electron development shell:

```sh
npm run electron:dev
```

Local desktop package:

```sh
npm run electron:dist
```

Packages are written to `dist`. A successful local package is a verification artifact until signing, package-specific runtime checks, and release certification pass. Steam SDK redistributables are provisioned separately. Local gameplay can run when Steam is unavailable.

## Mobile

```sh
npm run build:mobile
npm run mobile:sync
```

See [docs/release/mobile-release-guide.md](docs/release/mobile-release-guide.md) for packaging details.

## Verify changes

Run the same source checks CI uses:

```sh
npm ci
npm run typecheck
npm run lint
npm run test:unit
npm run test:architecture
npm run build
```

Useful additional checks:

```sh
npm audit --audit-level=moderate
npm run test:coverage:critical
npm run test:coverage:retention
npm run test:bundle-budget
```

`npm run test:unit` runs the Vitest suite, then the isolated weekly performance budget test.

For browser regression, build the separate instrumented artifact first:

```sh
npx playwright install chromium
npm run build:e2e
npm run test:e2e:youth-ea
```

Playwright uses `out-e2e`. Shipping packages use `out`. Do not run concurrent builds in the same checkout because they share temporary Next.js output.

## Project layout

| Path | Role |
| --- | --- |
| `src/app` | Next.js routes: landing redirect, `/play`, privacy |
| `src/engine` | Deterministic simulation: calendar, scouting, world, youth, finance |
| `src/stores` | Zustand game, tutorial, settings, and auth state |
| `src/components/game` | Player-facing screens and workspaces |
| `src/lib` | Saves, Steam, optional Supabase, accessibility helpers |
| `electron/` | Desktop shell, CSP, native saves, Steam IPC |
| `tests/` | Unit, invariant, persistence, and release checks |
| `e2e/` | Playwright browser journeys |
| `supabase/` | Optional cloud schema and disabled leaderboard function |
| `docs/` | Release, design, and audit records |

Youth Scout workspaces are Desk, Planner, Prospects, Reports, World, and Career.

## Optional services

`NEXT_PUBLIC_SENTRY_DSN` enables renderer exception reporting at compile time. Reports keep the error type, sanitized compiled stack locations, build SHA, and a fixed renderer tag. They omit raw error messages, local filesystem paths, account/request data, breadcrumbs, and save contents. Missing DSN means no Sentry client is initialized.

Supabase credentials are optional. Cloud saves and the global leaderboard stay disabled in this build. Keep online feedback disabled until its backend controls are certified. Never put service-role keys, asset-generation API keys, or signing credentials in `NEXT_PUBLIC_*` variables.

## Continuous integration

GitHub Actions workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on pull requests and `main`:

1. `npm ci`
2. `npm audit --audit-level=moderate`
3. typecheck
4. lint
5. unit and migration tests
6. architecture, coverage, and replayability gates
7. production static export

The desktop quality workflow in [`.github/workflows/build.yml`](.github/workflows/build.yml) adds browser, accessibility, and package checks. Full release soaks are separate multi-hour jobs.

## Release and support

- [December 2026 repository health audit](docs/AUDIT-2026-12.md)
- [Release evidence and exact-candidate checks](docs/release/release-evidence.md)
- [Candidate certification and promotion](docs/release/release-certification.md)
- [Steam and signing setup](docs/steam-ci-setup.md)
- [Packaged runtime matrix](docs/release/packaged-runtime-matrix.md)
- [Crash, rollback, and installer runbooks](docs/release/operations/README.md)

Passing source tests does not certify a signed installer, Steam integration, physical hardware, or human usability/accessibility. Release evidence must refer to the exact source candidate and package bytes being distributed.

## Troubleshooting

- **`npm ci` fails after a branch switch.** Delete `node_modules` and run `npm ci` again. Do not mix `npm install` with a lockfile from another branch unless you intend to change dependencies.
- **Port 3000 is already in use.** Stop the other process, or run `npm start -- --port 3100` for the production preview.
- **Build fails because `.next` is busy.** Stop `npm run dev` first. Do not run `npm run build` and `npm run build:e2e` at the same time in one checkout.
- **Playwright cannot find a browser.** Run `npx playwright install chromium`.
- **The game opens but cloud login is unavailable.** That is expected. Cloud saves are disabled; careers save locally in IndexedDB.

The current improvement work is tracked in [`docs/QUALITY_IMPLEMENTATION.md`](docs/QUALITY_IMPLEMENTATION.md). Earlier canonical reports are preserved under `docs/history/canonical-readiness-20260904`.

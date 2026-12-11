# linktre — backend API

NestJS 11 + TypeScript REST API for Linkpost, a "link in bio" app. Data in **Firestore**, sign-in with **Firebase Auth** ID tokens, both through the Firebase Admin SDK.

**Start with [docs/CODEMAP.md](docs/CODEMAP.md)**: routes → files, and where each kind of change goes. Feature ideas: [docs/FEATURES.md](docs/FEATURES.md). Update the map when you add, move or delete a route or module.

## The Linkpost system

Two git repositories, checked out side by side:

| Repo | Role | Stack | Default branch |
|---|---|---|---|
| `linktre` (this one) | REST API | NestJS 11, Firestore, Firebase Admin | `master` |
| `../linktre-app` | Dashboard: sign in, manage trees, links, theme, analytics | Vite, React 19, MUI 9, TanStack Query | `master` |

Domain: a **user** owns up to 10 **trees**; a tree has a unique public name and up to 100 **links**.

The HTTP contract is [docs/api.md](docs/api.md). `linktre-app` (dashboard and public pages) depends on it: a route or response change needs matching changes there and in `linktre-app/src/lib/api.ts` / `types.ts`.

## Commands

```bash
npm ci
npm run build          # dist/
npm run start:dev      # watch mode; needs .env (or emulators)
npm run lint           # ESLint 9 flat config, type-aware
npm run typecheck
npm test               # unit tests (src/**/*.spec.ts), no Firebase needed
npm run test:e2e       # starts Auth + Firestore emulators, runs test/app.e2e-spec.ts, stops them
npm run check:all      # every check in both repos, including the browser e2e tests
npm run emulators      # Auth, Firestore, Storage emulators + UI on :4000 for local dev
npm run migrate:users -- --dry-run   # see "Migrating auth users"
npm run seed           # fill the running dev emulators with demo users, pages and analytics
```

The emulators need **Java 21+**. The test scripts find one through `JAVA_HOME` or Homebrew's `openjdk*`, even when the default `java` is older. `npm run emulators` doesn't; for it, put a newer JDK first on the PATH, e.g. `PATH="/opt/homebrew/opt/openjdk@27/bin:$PATH" npm run emulators`.

## Demo data

With `npm run emulators` running, `npm run seed` (`src/scripts/seed-emulators.ts`, data in `seed-data.ts`) creates two users and four pages with 30 days of analytics: `demo@example.com` owns `demo-creator` (11 rows: a featured link, a YouTube embed, a section header, a divider, one hidden, one scheduled for next week, one expired; WhatsApp and email socials), `demo-shop` (no analytics) and `demo-hidden` (`hideFromSearch`); `other@example.com` owns `other-person`, for trying 403s. Password `password123`; phone sign-in with `+15555550100` / `+15555550101`, code from the emulator UI. Ids are fixed (`seed-demo-creator`, …), so re-running resets that data only. It refuses any non-local emulator host and ignores `PROJECT_ID` from `.env`. When the tree, link or analytics shape changes, update `seed-data.ts`; its spec checks the counters stay consistent.

## Configuration

Copy `.env.example` to `.env`. Either fill in the service account (`PROJECT_ID`, `PROJECT_CLIENT_EMAIL`, `PROJECT_KEY`) or uncomment the emulator variables. Set `CORS_ORIGINS` to the dashboard and public site origins in production; empty allows every origin. Set `ANALYTICS_SALT` to a long random secret in production (salt of the hashed visitor ids); empty uses a development default. `ANALYTICS_COUNTRY_HEADER` (optional, e.g. `cf-ipcountry`) names the request header the analytics read the visitor's country from; set it only when an edge in front of the API sets and overwrites that header. Unset, every country is `unknown`. `TRUST_PROXY` (optional, default 1) is the number of proxies in front of the API that append to `X-Forwarded-For`: 1 on plain Cloud Run or Render, 2 with a CDN or load balancer in front of that, 0 with no proxy. Too high lets clients choose their own IP and dodge per-IP rate limits; too low makes every visitor share the proxy's IP. How to check it: "Check the client IP" in [docs/deploy-cloud-run.md](docs/deploy-cloud-run.md).

## Layout

```
src/
  main.ts                  CORS, trust proxy (TRUST_PROXY), Swagger at /api, listen
  app.module.ts            global AuthGuard, ValidationPipe, ResponseInterceptor, AllExceptionsFilter, throttler
  firebase/                Admin SDK init (firebase.app.ts), injection tokens and collection names
  common/                  auth guard, @Public/@CurrentUser/@ResponseMessage, envelope, error filter, coded(), time helpers
  module/
    user/                  /me: profile synced from the token
    tree/                  /trees: CRUD, name rules, theme constants
    link/                  /trees/:treeId/links: CRUD and reorder
    analytics/             counters and /trees/:treeId/analytics
    public/                /public/trees/:name, view counting, /r/:treeId/:linkId click redirect
    health/                / and /health
  scripts/migrate-auth-users.ts
firestore.rules            deny-all for clients (only the Admin SDK touches Firestore)
storage.rules              users write images < 2 MB to profile_pic/{uid}/
```

## Firestore data model

```
users/{uid}                        displayName, email, phone, photoURL, createdAt, updatedAt, lastLoginAt
trees/{treeId}                     ownerUid, name, title, bio, avatarUrl, socials{}, theme{}, views, clicks, linkCount, createdAt, updatedAt
trees/{treeId}/links/{linkId}      type?, title, url, embedUrl?, featured?, enabled, position, clicks, startsAt?, endsAt?, createdAt, updatedAt
trees/{treeId}/daily/{YYYY-MM-DD}  date, views, visitors?, totalClicks, clicks{linkId: n}, referrers?{host: n}, devices?{type: n}, countries?{code: n}     (UTC days)
trees/{treeId}/visitors/{hash}     viewedAt?, clicks?{linkId: Timestamp}, expiresAt     (de-duplication markers; TTL on expiresAt)
treeNames/{name}                   treeId, ownerUid      (one doc per name: guarantees uniqueness)
```

`type` is `link`|`header`|`divider`|`embed` (missing = `link`; headers store url `''`, dividers title and url `''`; an `embed` stores the canonical YouTube/Spotify/SoundCloud page `url` plus the API-built iframe `embedUrl`, both derived in `link.embed.ts`, and is not counted in `linkCount`; `link` and `embed` redirect via `/r/`, only `link` is listed in per-link analytics) and `featured` a boolean (missing = false; only links). `socials` values are URLs except `whatsapp` (`+<digits>`) and `email`. Analytics (`module/analytics/visit.ts`, `AnalyticsDao`): bots are not counted; a visitor is a salted hash (`ANALYTICS_SALT`) of the UTC day, tree, IP and user agent, and repeat views (or clicks on the same link) within 30 minutes are ignored, checked in the same transaction as the counters. `visitors` counts each visitor's first view of a day; `referrers`/`devices`/`countries` are capped maps (25/3/50 keys, then `other`). Daily fields added later are missing on older docs and read as 0. `startsAt`/`endsAt` are Timestamps or null (missing on older links = null); visibility is computed at read time by `isLive` in `module/link/link.schedule.ts`, with no background job.

There are no composite indexes: queries are single-field and small results are sorted in memory. Keep it that way or add the index to `firestore.indexes.json`.

## Conventions

- Layers per module: `controller` → `service` (rules, ownership) → `dao.service` (Firestore only). DAO methods return API shapes (`Tree`, `Link`, `User`) with ISO date strings, built by a static `toX(snapshot)`.
- **Every owner-only operation goes through `TreeService.getOwned(uid, treeId)`**, which throws 404/403. Never take a user id from the URL or body; use `@CurrentUser()`.
- Routes are authenticated by default; mark public ones `@Public()`. Every route is rate-limited by the global `UserThrottlerGuard` (per user when signed in, else per IP; 120/min per route); tighten a public route with `@Throttle`, opt out with `@SkipThrottle()`.
- Route params that are document ids use `TreeIdPipe` / `LinkIdPipe` (`common/ids.ts`): `@Param('treeId', TreeIdPipe)`. Never pass an unchecked id to `.doc()`.
- Controllers return plain data; `ResponseInterceptor` wraps it as `{ status, code, msg, data }`. Set code/msg with `@ResponseMessage('CODE', 'Message')`. Don't use `@Res()` except for the redirect.
- Errors: throw Nest HTTP exceptions with `coded('MACHINE_CODE', 'Human message')`; the filter makes `{ status, code, msg, data: null, errors? }`.
- DTOs use class-validator; the global pipe has `whitelist` + `forbidNonWhitelisted`, so unknown fields are a 400. Normalise input with `@Transform` (trim, lowercase names).
- Name changes and creates go through a transaction that claims `treeNames/{name}`.
- Theme ids, social keys, name pattern, reserved names and limits live in `module/tree/tree.constants.ts`. The frontends copy the ids in `theme/presets.json`; change all three together.
- Imports are relative (no `src/` alias).

## Working with agents

`/feature <description>` runs the `feature-builder` agent (plan, tests first, implement across the two repos, optimise, verify, sync docs) and then the `quality-reviewer` agent, looping until it passes. Definitions: `.claude/agents/`, `.claude/skills/feature/`; guardrails (no push/merge/deploy, no `.env`) in `.claude/settings.json`. `scripts/verify-changed.sh [--quick]` runs only the checks the current change needs; `npm run check:all` is the final gate.

## Testing

Before calling anything done, run `npm run check:all` (`scripts/check-all.sh`): lint, typecheck, unit tests and build in both repos, then the API e2e and the browser e2e suites, with a pass/fail summary. `--quick` skips both e2e suites.

- Unit tests mock the DAO (`*.service.spec.ts`); the guard, envelope interceptor and error filter have their own specs in `common/`.
- `test/app.e2e-spec.ts` runs the real app against the emulators, signing users up through the Auth emulator REST API. Add a case there for every new route, including the 401/403 path.
- `test/jest-e2e.json` compiles the ESM-only `jose` package (used by firebase-admin) with ts-jest; keep that transform.
- `scripts/with-emulators.sh <emulators> "<command>"` finds Java 21+ and runs the command inside `firebase emulators:exec`; both e2e suites use it. Tests use `firebase.test.json` (Auth 9299, Firestore 8280, Storage 9399, no UI), so they run while `npm run emulators` (`firebase.json`: 9099, 8080, 9199, UI 4000) is up.
- Browser tests for the whole stack (dashboard + public site + this API) are in `../linktre-app/e2e/`; see "Browser e2e tests" in `../linktre-app/AGENTS.md`. They start this API with `npm run build && node dist/main` on port 8100 and `RATE_LIMIT_DISABLED=true` (only for tests: it turns off the throttler). A route or response change usually needs a matching change there.

## Migrating auth users

`npm run migrate:users -- --dry-run`, then without `--dry-run`. It creates `users/{uid}` for every Firebase Auth user that has none and removes the legacy numeric `id` custom claim from the Postgres version. Existing profiles are left alone; re-running changes nothing. It uses the credentials in `.env`, so check `PROJECT_ID` before running for real.

## Deployment

**A push to `master` deploys to production** (Cloud Run) once the tests pass: `.github/workflows/api.yml`, which also tests every PR. Setup and rollback: "Automatic deploys" in [docs/deploy-cloud-run.md](docs/deploy-cloud-run.md).

Google Cloud Run (recommended, short wake-up): `Dockerfile` plus [docs/deploy-cloud-run.md](docs/deploy-cloud-run.md); set only `PROJECT_ID`, `CORS_ORIGINS` and `ANALYTICS_SALT` (plus `ANALYTICS_COUNTRY_HEADER` if a CDN in front sets a country header), since the service's own identity replaces the key (`initFirebaseApp` falls back to application default credentials when `PROJECT_CLIENT_EMAIL` and `PROJECT_KEY` are unset). Render: `render.yaml` is a Blueprint (New → Blueprint in the Render dashboard) that builds and deploys `master` on every push, with `/health` as the health check; it asks for the secrets on creation. Heroku-style hosts: `Procfile` runs `npm run start:prod`; `heroku-postbuild` builds. Required env: `PROJECT_ID`, `PROJECT_CLIENT_EMAIL`, `PROJECT_KEY`, `CORS_ORIGINS`, `ANALYTICS_SALT`, `PORT` (set by the host). Deploy rules with `npx firebase deploy --only firestore:rules,storage --project <id>`, and the analytics markers' TTL policy (`firestore.indexes.json`) with `--only firestore:indexes`.

## Known limitations

- Rate limiting is in memory, per instance. Per-IP limits are only as good as `TRUST_PROXY`: it must match the real number of proxies (see Configuration).
- Emulator mode (`FIRESTORE_EMULATOR_HOST` / `FIREBASE_AUTH_EMULATOR_HOST`) is refused when `NODE_ENV=production` or on Cloud Run (`K_SERVICE`): the Auth emulator trusts unsigned tokens. Running the Docker image against emulators needs `NODE_ENV` overridden.
- Views and clicks are de-duplicated per visitor (IP + user agent) for 30 minutes and per UTC day for unique visitors, so people sharing an IP and browser version count once, and a visit across UTC midnight counts twice. Bot filtering is by user agent only.
- Countries are `unknown` unless `ANALYTICS_COUNTRY_HEADER` is set; Cloud Run itself sets no country header, so that needs a CDN or load balancer that adds one (and overwrites it, since clients can send any header).
- Swagger UI (`/api`) and the OpenAPI JSON (`/api-json`) are public in every environment, on purpose: they describe the routes, not data, and every route still enforces its own auth.
- Reordering while another tab adds a link can leave two links with the same position (the order is still stable).

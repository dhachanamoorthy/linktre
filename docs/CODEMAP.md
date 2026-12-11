# Code map: linktre (API)

Read this first to find where a change goes. Conventions are in [AGENTS.md](../AGENTS.md); the HTTP contract is [api.md](api.md). Paths are relative to the repo root.

## Request lifecycle

`main.ts` (CORS, trust proxy from `TRUST_PROXY` via `common/trust-proxy.ts`, Swagger `/api`) → `app.module.ts` wires the globals:

0. `common/security-headers.ts` (middleware, applied in `AppModule.configure`): nosniff, no framing, HSTS; drops `X-Powered-By`.
1. `common/auth.guard.ts`: verifies the Firebase ID token, sets the `AuthUser`. Skipped by `@Public()`.
   Then `common/user-throttler.guard.ts`: rate limit per route, per user id (signed in) or IP (public).
2. `ValidationPipe` (whitelist + forbidNonWhitelisted): unknown body fields are a 400.
3. controller → service → dao.service.
4. `common/response.interceptor.ts` wraps the result as `{ status, code, msg, data }`; `common/all-exceptions.filter.ts` shapes errors.

## Routes → code

| Route | Auth | Controller | Service method | DAO |
|---|---|---|---|---|
| `POST /me/sync`, `GET /me`, `PATCH /me` | yes | `module/user/user.controller.ts` | (calls DAO directly) | `user.dao.service.ts` `syncFromToken`, `findByUid`, `update` |
| `GET /trees`, `POST /trees` | yes | `module/tree/tree.controller.ts` | `TreeService.listForOwner`, `create` | `TreeDao.findByOwner`, `create` |
| `GET/PATCH/DELETE /trees/:id` | yes | same | `getOwned`, `update`, `delete` | `findById`, `update`, `delete` |
| `GET /trees/names/:name/available` | public | same | `checkName` | `findIdByName` |
| `GET/POST /trees/:treeId/links`, `PATCH/DELETE …/:linkId`, `PUT …/links/order` | yes | `module/link/link.controller.ts` | `LinkService.list/create/update/delete/reorder` (schedule check: `link.schedule.ts` `assertValidSchedule`; type rules: `assertFieldsFitType` in `link.service.ts`; embed URLs: `requireEmbed` in `link.embed.ts`) | `link.dao.service.ts` |
| `GET /trees/:treeId/analytics?days=` | yes | `module/analytics/analytics.controller.ts` | `AnalyticsService.forTree` (breakdowns: `topEntries` in `visit.ts`) | `analytics.dao.service.ts` `dailySince` |
| `GET /public/trees/:name`, `GET /public/sitemap`, `POST /public/trees/:name/view` (body `RecordViewDto` in `public.dto.ts`), `GET /r/:treeId/:linkId` | public | `module/public/public.controller.ts` (`@Visitor()` reads IP, user agent, Referer, and the country header named by `ANALYTICS_COUNTRY_HEADER`) | `PublicService.getTree/sitemap/recordView/resolveClick` (bot filter and visitor id: `toVisit` in `analytics/visit.ts`) | tree, link, analytics DAOs (`recordView`/`recordClick` de-duplicate) |
| `GET /`, `GET /health` | public | `module/health/health.controller.ts` | none | none |

## Where things live

| I want to… | Go to |
|---|---|
| Add a field to a tree | `tree.types.ts` (shape), `tree.dto.ts` (validation), `tree.dao.service.ts` (`toTree`, `update`), `tree.service.ts` if there is a rule, then `docs/api.md`, `linktre-app/src/lib/types.ts` |
| Add a theme preset, font, button style or social key | `module/tree/tree.constants.ts` **and** `linktre-app/src/theme/presets.json`, `linktre-app/src/lib/types.ts` |
| Add a social network | `SOCIAL_KEYS` in `tree.constants.ts`, a field in `SocialsDto` (`tree.dto.ts`; non-URL values like `whatsapp`/`email` get their own rule), then the app's `lib/types.ts`, `lib/socials.ts` (label, validation, `socialHref`), `public/SocialIcon.tsx` |
| Change a limit (10 trees, 100 links) or reserved names | `tree.constants.ts`; the app mirrors limits in `linktre-app/server/site.ts` |
| Add an endpoint | new method in controller + service + dao, a DTO if it has a body, an e2e case in `test/app.e2e-spec.ts` (with the 401/403 path), `docs/api.md`, `linktre-app/src/lib/api.ts` |
| Add a module | `module/<name>/{module,controller,service,dao.service,dto,types}.ts`, import it in `app.module.ts` |
| Return a new error code | `throw new XException(coded('CODE', 'Message'))` (`common/errors.ts`) |
| Count a new event | `analytics.dao.service.ts` (`recordView`/`recordClick` show the transaction pattern with the visitor marker); daily docs are UTC (`common/time.ts`) |
| Change bot filtering, de-duplication window, device/referrer/country parsing, breakdown caps | `module/analytics/visit.ts` (pure, `visit.spec.ts`); the TTL of the markers is `firestore.indexes.json`; the dashboard shows them in `linktre-app/src/components/AnalyticsPanel.tsx` |
| Change Firestore access rules | `firestore.rules`, `storage.rules` (deploy separately, see AGENTS.md) |
| Change the demo data | `src/scripts/seed-data.ts` (pure, unit-tested), `seed-emulators.ts` (writes to the emulators); keep in step with the data model |
| Add an embed provider or change what can be embedded | `link.embed.ts` (`parseEmbed`, pure, `link.embed.spec.ts`: canonical URL + iframe URL per provider; iframe hosts must be added to the app's `frame-src` if it sets a CSP), the app's `lib/embed.ts` (preview/validation mirror) |
| Add a link type or a per-type rule (header, divider, embed, featured) | `LINK_TYPES` in `link.types.ts`, `link.dto.ts` (`ValidateIf`), `assertFieldsFitType` in `link.service.ts`, `PublicService.resolveClick` (`link` and `embed` redirect; an embed's fallback link), analytics `links` filter; the app's `lib/types.ts`, `LinksPanel`, `PublicPage` |
| Change when a link is shown (schedule, enabled) | `module/link/link.schedule.ts` `isLive`, used by `PublicService.getTree` and `resolveClick`; the dashboard mirrors it in `linktre-app/src/lib/schedule.ts` |
| Change CI or deploy | `.github/workflows/api.yml`, `Dockerfile`, `docs/deploy-cloud-run.md` |

## Shared building blocks (`src/common`, `src/firebase`)

- `decorators.ts`: `@Public()`, `@CurrentUser()` (the only source of a user id), `@ResponseMessage(code, msg)`.
- `ids.ts`: `isDocId`, `TreeIdPipe`, `LinkIdPipe` (a malformed id in a path is a 404 before Firestore).
- `errors.ts`: `coded()`. `time.ts`: `toIso`, `dayKey`, `lastDays`.
- `firebase/firebase.app.ts`: Admin SDK init (service-account env vars, else application default credentials, else emulator). `firebase.constants.ts`: injection tokens and collection names.

## Data

Collections and fields: "Firestore data model" in AGENTS.md. Invariants that span files:

- Unique name: `treeNames/{name}` is claimed inside the transaction in `TreeDao.create`/`update`/`delete`.
- `trees.linkCount` (plain links only, not headers, dividers or embeds) is kept by `LinkDao.create`/`delete` in the same transaction as the link; the 100-row cap (every type) is enforced there with a `count()` query.
- `trees.views`/`clicks` and `daily/{day}` are bumped together by `AnalyticsDao`, in one transaction with the `visitors/{hash}` marker that de-duplicates them (raw IPs and user agents are never stored).
- New `daily` fields must stay optional: older docs lack `visitors` and the breakdown maps.
- A link is visible to visitors only when `isLive` (enabled and inside `startsAt`/`endsAt`); the public page and the `/r/` redirect must both use it.
- Owner check: always `TreeService.getOwned(uid, treeId)` first.

## Tests

| Test | Covers |
|---|---|
| `src/**/*.service.spec.ts` | rules, with the DAO mocked |
| `src/common/*.spec.ts` | guard, envelope, time helpers |
| `src/module/*/*.dto.spec.ts` | DTO validation: schedule times, link types, socials (WhatsApp, email) |
| `src/module/link/link.embed.spec.ts` | embed URL parsing per provider and rejection cases |
| `src/module/link/link.schedule.spec.ts` | `isLive`, schedule validation |
| `src/module/analytics/visit.spec.ts`, `analytics.dao.service.spec.ts` | bot, device, referrer and country parsing, visitor ids, caps; the de-duplication transaction (fake Firestore) |
| `test/app.e2e-spec.ts` | every route against the emulators |

`npm run check:all` runs everything in this repo and the dashboard.

## Keeping this map true

If you add, move or delete a route, module or constant listed above, update this file in the same change.

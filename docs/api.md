# HTTP API

Source of truth: the controllers in `src/module/*/*.controller.ts` and the DTOs next to them. Swagger UI is served at `/api` (JSON at `/api-json`). Covered end to end by `test/app.e2e-spec.ts`.

## Auth

`Authorization: Bearer <Firebase ID token>` on every route not marked *public*. Missing → 401 `TOKEN_MISSING`; bad or expired → 401 `TOKEN_INVALID`; revoked → 401 `TOKEN_REVOKED`. The caller is always the token's user; no route takes a user id.

## Envelope

Success:

```json
{ "status": 200, "code": "TREE_FETCHED", "msg": "Tree fetched", "data": { } }
```

Error (`errors` only for validation failures):

```json
{ "status": 400, "code": "VALIDATION_FAILED", "msg": "Validation failed", "data": null, "errors": ["name must be ..."] }
```

Common error codes: `TREE_NOT_FOUND`, `TREE_FORBIDDEN` (403), `TREE_NAME_TAKEN` (409), `TREE_NAME_RESERVED`, `TREE_LIMIT_REACHED`, `LINK_NOT_FOUND`, `LINK_LIMIT_REACHED`, `LINK_ORDER_MISMATCH`, `INVALID_SCHEDULE` (400, link end not after its start), `USER_NOT_FOUND`, `TOO_MANY_REQUESTS` (429).

Unknown body fields are rejected (400).

## Types

```ts
Tree   { id, ownerUid, name, title, bio, avatarUrl|null, socials, theme, hideFromSearch, views, clicks, linkCount, createdAt, updatedAt }
Link   { id, title, url, enabled, position, clicks, startsAt|null, endsAt|null, createdAt, updatedAt }
User   { uid, displayName, email, phone, photoURL, createdAt, updatedAt, lastLoginAt }
Theme  { preset: classic|midnight|sunset|forest|ocean|mono,
         buttonStyle: rounded|pill|square|outline,
         fontFamily: inter|montserrat|serif|mono,
         accent: '#rrggbb'|null, background: '#rrggbb'|null }
Socials  { instagram?, youtube?, x?, facebook?, linkedin?, github?, tiktok?, website? }   // http(s) URLs
```

Dates are ISO strings. Tree names: 3-30 of `a-z 0-9 _ -`, lowercased by the API, some reserved (`api`, `admin`, …). URLs must be `http(s)://` with a dotted host.

## Routes

| Method and path | Body / query | `data` |
|---|---|---|
| `GET /`, `GET /health` *public* | | `{ status: 'ok' }` |
| `POST /me/sync` | | `User`. Creates the profile on first call; refreshes email, phone, lastLoginAt; keeps edited name/photo. Call after every sign-in. |
| `GET /me` | | `User` (404 if never synced) |
| `PATCH /me` | `{ displayName?, photoURL?: url\|null }` | `User` |
| `GET /trees` | | `Tree[]`, newest first |
| `POST /trees` → 201 | `{ name, title? }` | `Tree` (title defaults to name) |
| `GET /trees/names/:name/available` *public* | | `{ name, available: true }` or `{ name, available: false, reason: 'invalid'\|'reserved'\|'taken' }` |
| `GET /trees/:id` | | `Tree` |
| `PATCH /trees/:id` | `{ name?, title?, bio?, avatarUrl?: url\|null, socials?, theme?, hideFromSearch?: boolean }` | `Tree`. `socials` and `theme` replace the stored objects; `""` removes a social. Renaming frees the old name. |
| `DELETE /trees/:id` | | `{ id }`. Deletes links and analytics, frees the name. |
| `GET /trees/:id/links` | | `Link[]` by position, including disabled |
| `POST /trees/:id/links` → 201 | `{ title, url, enabled?, startsAt?, endsAt? }` | `Link`, appended last |
| `PUT /trees/:id/links/order` | `{ ids: string[] }`, every link id once | `Link[]` in the new order |
| `PATCH /trees/:id/links/:linkId` | `{ title?, url?, enabled?, startsAt?: time\|null, endsAt?: time\|null }` | `Link`. `null` clears a time. The schedule is checked after merging with the stored link. |
| `DELETE /trees/:id/links/:linkId` | | `{ id }` |
| `GET /trees/:id/analytics` | `?days=1..90` (default 30) | `{ range{from,to,days}, totals{views,clicks}, period{views,clicks}, daily[{date,views,clicks}], links[{id,title,enabled,clicks}] }` |
| `GET /public/trees/:name` *public* | | `{ tree{id,name,title,bio,avatarUrl,socials,theme,hideFromSearch,updatedAt}, links[{id,title,url}] }`. Live links only (see "Link scheduling"), in order; the schedule itself is not exposed. The site renders `noindex` when `hideFromSearch`. |
| `GET /public/sitemap` *public* | | `{ pages[{name, updatedAt}] }`: every page whose owner has not turned on `hideFromSearch` (at most 50,000). Feeds the public site's `sitemap.xml`. |
| `POST /public/trees/:name/view` *public* → 202 | | `null`. Counts a page view. |
| `GET /r/:treeId/:linkId` *public* | | **302** to the link URL after counting a click; 404 JSON (`LINK_NOT_FOUND`) if missing or not live (disabled or outside its schedule). |

### Link scheduling

`startsAt` and `endsAt` are optional ISO 8601 date-times **with a zone** (`2026-07-01T09:00:00Z` or `…+05:30`) in the years 1000–9999 UTC (otherwise `VALIDATION_FAILED`); returned as UTC ISO strings, or `null` when unset (also for links created before the fields existed). A link is **live** when `enabled` and `startsAt <= now` (if set) and `now < endsAt` (if set). Only live links appear on the public page and redirect through `/r/`; the owner's `GET /trees/:id/links` lists every link with its schedule. `endsAt` must be after `startsAt` (`INVALID_SCHEDULE`); an `endsAt` in the past is allowed and simply hides the link. Evaluated on every read, with no background job; the public site's CDN cache (15 s, served stale for up to 60 s more) can delay a start or end by about that long.

Public routes are rate-limited per IP (view: 30/min, redirect: 60/min, others 120/min).

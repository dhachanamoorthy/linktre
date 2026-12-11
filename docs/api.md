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

Common error codes: `TREE_NOT_FOUND`, `TREE_FORBIDDEN` (403), `TREE_NAME_TAKEN` (409), `TREE_NAME_RESERVED`, `TREE_LIMIT_REACHED`, `LINK_NOT_FOUND`, `LINK_LIMIT_REACHED` (100 rows per page, headers and dividers included), `LINK_ORDER_MISMATCH`, `INVALID_SCHEDULE` (400, link end not after its start), `LINK_FIELDS_INVALID` (400, a field the link's type cannot have), `USER_NOT_FOUND`, `TOO_MANY_REQUESTS` (429).

Unknown body fields are rejected (400).

## Types

```ts
Tree   { id, ownerUid, name, title, bio, avatarUrl|null, socials, theme, hideFromSearch, views, clicks, linkCount, createdAt, updatedAt }   // linkCount: plain links only, not headers or dividers
Link   { id, type: link|header|divider, title, url, featured, enabled, position, clicks, startsAt|null, endsAt|null, createdAt, updatedAt }
User   { uid, displayName, email, phone, photoURL, createdAt, updatedAt, lastLoginAt }
Theme  { preset: classic|midnight|sunset|forest|ocean|mono,
         buttonStyle: rounded|pill|square|outline,
         fontFamily: inter|montserrat|serif|mono,
         accent: '#rrggbb'|null, background: '#rrggbb'|null }
Socials  { instagram?, youtube?, x?, facebook?, linkedin?, github?, tiktok?, website?, threads?, twitch?, spotify?,   // http(s) URLs
           whatsapp?,   // phone number, stored as '+<digits>'; the page links https://wa.me/<digits>
           email? }     // email address; the page links mailto:<address>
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
| `POST /trees/:id/links` → 201 | `{ type?, title?, url?, featured?, enabled?, startsAt?, endsAt? }` | `Link`, appended last. See "Link types". |
| `PUT /trees/:id/links/order` | `{ ids: string[] }`, every link id once | `Link[]` in the new order |
| `PATCH /trees/:id/links/:linkId` | `{ title?, url?, featured?, enabled?, startsAt?: time\|null, endsAt?: time\|null }` | `Link`. `null` clears a time. The schedule and the type rules are checked against the stored link. `type` cannot change. |
| `DELETE /trees/:id/links/:linkId` | | `{ id }` |
| `GET /trees/:id/analytics` | `?days=1..90` (default 30) | `{ range{from,to,days}, totals{views,clicks}, period{views,clicks}, daily[{date,views,clicks}], links[{id,title,enabled,clicks,periodClicks}] }`. `links` lists type `link` only; `clicks` is all-time, `periodClicks` the sum over the range (a link's click-through rate is `periodClicks / period.views`). |
| `GET /public/trees/:name` *public* | | `{ tree{id,name,title,bio,avatarUrl,socials,theme,hideFromSearch,updatedAt}, links[{id,type,title,url,featured}] }`. Live links only (see "Link scheduling"), in order; the schedule itself is not exposed. The site renders `noindex` when `hideFromSearch`. |
| `GET /public/sitemap` *public* | | `{ pages[{name, updatedAt}] }`: every page whose owner has not turned on `hideFromSearch` (at most 50,000). Feeds the public site's `sitemap.xml`. |
| `POST /public/trees/:name/view` *public* → 202 | | `null`. Counts a page view. |
| `GET /r/:treeId/:linkId` *public* | | **302** to the link URL after counting a click; 404 JSON (`LINK_NOT_FOUND`) if missing, not live (disabled or outside its schedule), or a header or divider. |

### Link types

`type` is `link` (default), `header` (a section title) or `divider` (a rule), fixed at creation. `link` needs `title` and `url`; `header` needs `title` and has no `url`; `divider` has neither (sending one is `LINK_FIELDS_INVALID`, a missing required one `VALIDATION_FAILED`). Headers and dividers are returned with `url: ''` (dividers also `title: ''`), are never clickable (`/r/` is a 404) and count no clicks. `featured` (default `false`) highlights a button; only a `link` can be `true`. Links stored before these fields existed read as `type: 'link'`, `featured: false`. Enabling and scheduling work the same for every type.

### Link scheduling

`startsAt` and `endsAt` are optional ISO 8601 date-times **with a zone** (`2026-07-01T09:00:00Z` or `…+05:30`) in the years 1000–9999 UTC (otherwise `VALIDATION_FAILED`); returned as UTC ISO strings, or `null` when unset (also for links created before the fields existed). A link is **live** when `enabled` and `startsAt <= now` (if set) and `now < endsAt` (if set). Only live links appear on the public page and redirect through `/r/`; the owner's `GET /trees/:id/links` lists every link with its schedule. `endsAt` must be after `startsAt` (`INVALID_SCHEDULE`); an `endsAt` in the past is allowed and simply hides the link. Evaluated on every read, with no background job; the public site's CDN cache (15 s, served stale for up to 60 s more) can delay a start or end by about that long.

Public routes are rate-limited per IP (view: 30/min, redirect: 60/min, others 120/min).

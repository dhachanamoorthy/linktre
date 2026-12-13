# Feature ideas

Candidates for Linkpost (API `linktre` + dashboard/public pages `linktre-app`). Effort: S = under a day, M = a few days, L = a week or more. "Touches" names the code areas, see each repo's `docs/CODEMAP.md`.

## Quick wins (S)

| Feature | Why | Touches |
|---|---|---|
| Link thumbnails / emoji icons | More visual pages | link `icon`; `LinksPanel`, `PublicPage` |
| Duplicate a page | Faster setup | `POST /trees/:id/duplicate`; `TreesPage` |

## Medium (M)

| Feature | Why | Touches |
|---|---|---|
| Custom domains | Pro look | `treeNames` + domain map, handler host routing, Netlify domains API |
| Analytics CSV export | Reporting | new `GET …/analytics.csv` |
| Page-level features: contact form, email/newsletter capture | Lead capture | new `subscribers` subcollection, public POST (throttled) |
| Embeds (YouTube, Spotify, SoundCloud) | Rich pages | link `type: embed`, sanitised iframe in `PublicPage` |
| Custom CSS-free theming: gradients, background image, custom fonts | Personalisation | `Theme` in constants, `presets.json`, `AppearancePanel` |
| Multiple auth providers (email link, Apple) | Reach | `LoginPage`, Firebase config |
| Link health check (broken URL warning) | Quality | scheduled job, `link.lastCheck` |
| Draft / unpublished page | Edit safely | tree `published`; public route 404s |
| Page templates / onboarding wizard | Faster first page | `NewTreeDialog`, `presets.json` |

## Larger (L)

| Feature | Why | Touches |
|---|---|---|
| Teams / collaborators per page | Agencies, brands | `members` on tree; `getOwned` becomes a role check (central, so one place) |
| Plans and billing (Stripe) | Revenue; ads are planned per AGENTS.md | new `billing` module, limits by plan, webhook |
| Ads or sponsored slots on public pages | Planned revenue | `PublicPage`, `handler.tsx`; update marketing copy rules |
| Link-in-bio commerce (products, tip jar) | Monetise creators | payments module |
| A/B testing links | Optimise clicks | variant model, analytics split |
| Public API keys / webhooks | Integrations and automation | key model, key auth guard beside `AuthGuard` |
| Real-time analytics (live visitors) | Engagement | streaming or short-poll endpoint |
| i18n of dashboard and public pages | Reach | extract strings; `site.ts` copy |
| Mobile app or PWA install | Edit on the go | `manifest.json` exists; offline editing is the work |

## Platform and reliability

| Item | Why | Notes |
|---|---|---|
| Shared rate limiting (Redis or Firestore) | Known limitation: per instance | `ThrottlerModule` storage |
| Fix reorder race (duplicate positions) | Known limitation | `LinkDao.reorder` |
| OpenAPI-generated types for the frontend | Removes hand-copied `types.ts` and constants | Swagger is already served at `/api`; generate to `linktre-app/src/lib/types.ts` |
| Component tests for the dashboard | Known gap | Vitest + Testing Library |
| Error monitoring and structured logs | Operate in production | Sentry or Cloud Logging |
| Image moderation / resizing on upload | Abuse and speed | Storage trigger |

## Shipped

- Account data export and deletion: `GET /me/export`, `DELETE /me` (`module/account`), "Your data" card on the Profile page.
- Link scheduling (show from / until): link `startsAt`/`endsAt`, evaluated at read time by `isLive` (`link.schedule.ts`) for the public page and `/r/`; dashboard schedule dialog and status chips.
- Copy-to-clipboard and "open page" buttons in `ShareDialog`.
- Section headers and dividers: link `type` (`link`|`header`|`divider`, fixed at creation; missing = `link`). Not clickable (`/r/` 404s), no clicks; "Add header"/"Add divider" in `LinksPanel`; rendered by `PublicPage`.
- Embeds: link `type` `embed` for YouTube, Spotify and SoundCloud (videos, tracks, albums, playlists). `link.embed.ts` parses the pasted URL into a canonical `url` and an API-built `embedUrl`; `PublicPage` renders a sandboxed lazy iframe from `embedUrl` only, with a fallback link through `/r/`; "Add embed" with a preview in `LinksPanel`.
- Featured links: link `featured` (type `link` only); star toggle in `LinksPanel`, `.lp-featured` in `page.css`.
- More socials: threads, twitch, spotify (URLs), whatsapp (phone number, linked as `wa.me`), email (linked as `mailto:`); `SOCIAL_KEYS` in both repos, `SocialIcon`, `lib/socials.ts`.
- Analytics v2: server-side bot filtering and 30-minute de-duplication of views and clicks (salted, daily-rotating visitor hash; markers with a TTL), unique visitors per day, per-day referrer/device/country breakdowns; `visit.ts`, `AnalyticsDao`, `AnalyticsPanel`. Follow-ups: true unique visitors across a range, a country source on Cloud Run (load-balancer header, see `ANALYTICS_COUNTRY_HEADER`), a configurable `trust proxy` for Cloudflare, clicks by referrer.
- Per-link click-through rate: analytics `links[].periodClicks` (from the daily buckets already read) / `period.views`, shown in `AnalyticsPanel`.

## Making the repos AI-agent friendly

Done: `AGENTS.md` per repo, `docs/CODEMAP.md` per repo, `check:all` as one verification command, emulator-backed e2e tests, `llms.txt` on the public site.

Next, in rough value order:

1. **Cross-repo change recipes**: a short checklist file for "add a field to a tree", "add an endpoint", "add a theme" (the CODEMAP tables are the start). Today three copies of theme ids and limits are kept in sync by hand.
2. **Generate shared types** from the API's OpenAPI document so the contract can't drift (see above), and make `check:all` fail on drift.
3. **Contract tests**: one test per frontend that loads `docs/api.md` examples or a recorded fixture, so a response change breaks the build.
4. **Seed script** (`npm run seed`) that fills the emulators with a demo user, page and links, so an agent can run the app and look at it without clicking through sign-in.
5. **Repo-level skills / slash commands** (`.claude/`): `/add-endpoint`, `/add-theme`, `/verify` (runs `check:all --quick`).
6. **Pre-commit or CI check** that CODEMAP lists every route (a small script comparing controller decorators to the table).
7. **Architecture decision log** (`docs/decisions/`) for non-obvious choices (why `treeNames` doc, why no composite indexes, why the dashboard is `app.html`).
8. **Pin tool versions** (`.nvmrc`, Java version note) so an agent's environment matches CI.

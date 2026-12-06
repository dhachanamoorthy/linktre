# Linkpost API

REST API for Linkpost: trees of links, public pages, click and view analytics. NestJS 11 + Firestore + Firebase Auth.

```bash
npm ci
cp .env.example .env    # service account, or the emulator lines
npm run emulators       # optional: local Auth/Firestore/Storage (needs Java 21+)
npm run start:dev       # http://localhost:8000, Swagger at /api
npm test && npm run test:e2e
npm run check:all   # all three repos: lint, typecheck, unit, build, API e2e, browser e2e
```

- API reference: [docs/api.md](docs/api.md)
- Deploying to Google Cloud Run: [docs/deploy-cloud-run.md](docs/deploy-cloud-run.md)
- Architecture and conventions: [AGENTS.md](AGENTS.md)
- Dashboard: [linktre-app](https://github.com/dhachanamoorthy/linktre-app) · Public page: [linktre-client](https://github.com/dhachanamoorthy/linktre-client)

# Night Watch

Mission 01 API foundation for the RUET CSE Fest 2K27 AI Hackathon.

## Requirements

- Node.js 24 or compatible
- PostgreSQL

## Local setup

```bash
cp .env.example .env
npm install
npm run dev
```

The service listens on `HOST:PORT` and uses `DATABASE_URL`. Pool limits use
`DATABASE_POOL_MAX`, `DATABASE_IDLE_TIMEOUT_MS`, and
`DATABASE_CONNECTION_TIMEOUT_MS`.

Check PostgreSQL connectivity without starting the HTTP server:

```bash
npm run db:check
```

## Commands

```bash
npm run dev
npm run build
npm start
npm test
npm run test:watch
npm run typecheck
npm run lint
npm run format:check
```

## Endpoints

- `GET /health` returns `{"status":"ok"}`
- `POST /decide` is registered with a temporary HTTP 501 response until event processing is implemented

Read `docs/AI_CONTEXT.md` before changing or extending the implementation.

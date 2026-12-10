# Night Watch

Mission 01 API foundation for the RUET CSE Fest 2K27 AI Hackathon.

## Requirements

- Node.js 22.12 or newer
- PostgreSQL

## Local setup

```bash
cp .env.example .env
npm install
npm run dev
```

The service listens on `HOST:PORT` and uses `DATABASE_URL` (a `postgresql://` connection string). `npm run dev`, `npm start` and `npm run db:check` (and `npm run db:migrate`) load `.env` and then `.env.local` if they exist; variables already set in the environment take precedence. Do not overwrite an existing `.env` with the example file.

Check database connectivity with `npm run db:check`. `GET /health` does not depend on the database. Run `npm run db:migrate` once before serving events (after a build, `node dist/scripts/db-migrate.js`). Tests need no credentials; the session tests are skipped unless `TEST_DATABASE_URL` points to a disposable PostgreSQL database.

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
npm run db:check
npm run db:migrate
```

## Endpoints

- `GET /health` returns `{"status":"ok"}`
- `POST /decide` handles every event type; rule texts are compiled by a deterministic parser (unknown wordings return 422)

Read `docs/AI_CONTEXT.md` before changing or extending the implementation.

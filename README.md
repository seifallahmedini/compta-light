# Compta-light

Accounting SaaS MVP for Tunisian SMEs: SCE double-entry ledger, supplier TEIF import, bank import, and monthly TVA / retenue à la source summary.

- Brief: `docs/brainstorm/2026-12-04-accountant-mvp.md`
- Plan: `docs/plans/2026-12-04-accounting-mvp/`

## Stack

PostgreSQL · Fastify · Drizzle · React + Vite · Vitest · Playwright · TypeScript everywhere (pnpm monorepo).

## Getting started

Needs Node 22+, pnpm (`corepack enable`) and Docker (or any PostgreSQL 17 on port 5432).

```bash
pnpm install
docker compose up -d                          # Postgres 17 on :5432
cp apps/api/.env.example apps/api/.env        # Windows: copy apps\api\.env.example apps\api\.env
pnpm dev                                      # creates the database, migrates, starts API :3000 + web :5173
```

Open http://localhost:5173 and create a company, or load a demo company with a month of data:

```bash
pnpm --filter @compta/api seed:demo   # demo@compta-light.tn / demo-compta-light (owner), comptable@compta-light.tn / demo-comptable
```

`pnpm test` runs unit and integration tests.

Integration tests need a Postgres. They use `TEST_DATABASE_URL` when it is set (CI and local servers); otherwise they start a throwaway Postgres with Testcontainers (needs Docker).

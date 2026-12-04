# Compta-light

Accounting SaaS MVP for Tunisian SMEs: SCE double-entry ledger, supplier TEIF import, bank import, and monthly TVA / retenue à la source summary.

- Brief: `docs/brainstorm/2026-12-04-accountant-mvp.md`
- Plan: `docs/plans/2026-12-04-accounting-mvp/`

## Stack

PostgreSQL · Fastify · Drizzle · React + Vite · Vitest · Playwright · TypeScript everywhere (pnpm monorepo).

## Getting started

```bash
pnpm install
docker compose up -d        # Postgres 17 on :5432
pnpm test                   # unit + integration (see TEST_DATABASE_URL below)
pnpm dev
```

Integration tests need a Postgres. They use `TEST_DATABASE_URL` when it is set (CI and local servers); otherwise they start a throwaway Postgres with Testcontainers (needs Docker).

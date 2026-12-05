# Implementation: accounting firm portfolio

Branch `feature/accountant-platform`, stacked on `feature/dashboard-todo` (which is stacked on `feature/invoice-preview`).

## Step 1: Firm schemas and portfolio status in the domain ✅

- Files:
  - `packages/domain/src/schemas/firms.ts`
  - `packages/domain/src/portfolio.ts` (+ test)
  - `index.ts`
- Change:
  - Zod schemas:
    - `FirmRoleSchema` (`admin` | `collaborator`)
    - `FirmSchema`
    - `FirmMemberSchema`
    - `CreateFirmInputSchema` (name)
    - `CreateClientInputSchema` (name, MF validated by `normalizeMf`, fiscal year)
    - `FirmInvitationSchema`
    - `AssignmentInputSchema`
    - `PortfolioRowSchema`: client, MF, assigned collaborators, status, month, counts, `toPay`
  - `portfolioStatus(dashboard)` returns the status and its sentence parts (D6).
- Verify: domain unit tests.
- Tests: U-401 … U-406

## Step 2: Firm tables (migration 0028) ✅

- Files:
  - `apps/api/src/db/schema/firms.ts`
  - `schema/index.ts`
  - `drizzle/0028_firms.sql` (generated, plus a hand-written `REVOKE ALL ... FROM app_user`)
  - `apps/api/test/tenancy.test.ts`
- Change:
  - Tables `firms`, `firm_members` (unique user), `firm_clients` (partial unique index: one active firm per tenant) and `firm_invitations` (hashed token, role always `collaborator`, expiry, `used_at`, `revoked_at`).
  - The tenancy test accepts tenant-keyed tables that are revoked from `app_user`.
- Verify: integration test that `app_user` cannot read the firm tables; the tenancy suite passes.
- Tests: I-411, I-412

## Step 3: Create a firm, read my firm ✅

- Files:
  - `apps/api/src/modules/firms/repo.ts`
  - `routes.ts`
  - registered in `app.ts`
  - test `apps/api/test/firms.test.ts`
- Change:
  - `POST /firms` (signed in, not already in a firm): creates the firm and an admin membership.
  - `GET /firm`: my firm, my role, its members and its active clients. 404 when the user is in no firm.
  - `/auth/me` gains `firm: { id, name, role } | null`.
- Verify: integration tests.
- Tests: I-421 … I-424

## Step 3b: Firm-only sessions (D10, added during the build) ✅

- Files:
  - `apps/api/src/db/schema/core.ts`, `drizzle/0029_*.sql` (nullable `sessions.tenant_id`)
  - `modules/auth/session.ts`, `repo.ts`, `routes.ts`
  - `modules/members/routes.ts` (switch)
  - `modules/firms/routes.ts`
  - `packages/domain/src/schemas/auth.ts` (`MeSchema.tenant` and `role` nullable)
  - web: `App`/auth guard and the places that read `me.tenant`
- Change:
  - `request.session` (user, session, optional company) next to `request.auth` (company sessions only).
  - `requireAuth` answers `409 NO_COMPANY` for firm-only sessions; `requireUser` for firm and account routes.
  - Login starts a firm-only session for a firm member without a company.
  - The web redirects to `/cabinet` when `me.tenant` is null (a placeholder page until step 8).
- Verify: integration and web tests.
- Tests: I-425 … I-428, W-477

## Step 4: Collaborator invitations ✅

- Files:
  - `modules/firms/invitations.ts`
  - `routes.ts`
  - test `firms.test.ts`
- Change: follows the company invitation code (hashed token, 7 days, single use).
  - `POST /firm/invitations` (admin): returns the link once.
  - `GET /firm-invitations/:token` (public preview).
  - `POST /firm-invitations/:token/accept`: with an existing account (password) or a new one. Refused if the user is already in a firm.
  - `DELETE /firm/invitations/:id`.
  - `DELETE /firm/members/:userId` (admin, not yourself): also deletes the collaborator's client memberships and sessions.
- Verify: integration tests.
- Tests: I-431 … I-436

## Step 5: Create a client file ✅

- Files:
  - `modules/auth/repo.ts` (split out `createTenant`)
  - `modules/firms/clients.ts`
  - `routes.ts`
  - `audit.ts` (new actions)
  - tests
- Change:
  - `POST /firm/clients` (any firm member). In one transaction it:
    - creates and seeds the tenant;
    - opens the fiscal year;
    - links it to the firm;
    - gives memberships to the creator and the firm admins;
    - audits `firm.client_created`.
  - Returns `{ tenantId }`.
  - Sign-up keeps working through the same `createTenant`.
- Verify: integration tests.
- Tests: I-441 … I-444

## Step 6: Assignments, ending a link, inviting the gérant ✅

- Files:
  - `modules/firms/clients.ts`
  - `routes.ts`
  - `modules/members/routes.ts` (invitation permission)
  - tests
- Change:
  - `PUT /firm/clients/:tenantId/assignees` (admin, full list of collaborator ids): inserts and deletes memberships, deletes sessions of removed users on that tenant, audits.
  - `POST /firm/clients/:tenantId/end` (admin): sets `ended`, removes all firm staff memberships and sessions, audits.
  - `POST /invitations` also allowed when the session user is admin of the firm actively linked to the session's tenant.
- Verify: integration tests, including the cross-tenant cases.
- Tests: I-451 … I-457

## Step 7: Portfolio endpoint ✅

- Files:
  - `modules/firms/portfolio.ts`
  - `routes.ts`
  - tests
- Change:
  - `GET /firm/portfolio`: lists the clients the user can see (D5), runs the dashboard query in `withTenant` for each, and maps it through `portfolioStatus`.
  - `?today=` is honoured only in tests (as for `/dashboard`).
  - Includes the assigned collaborators per client.
- Verify: integration tests, plus a timing test with 50 clients.
- Tests: I-461 … I-466

## Step 8: Create firm and portfolio page ✅

- Files:
  - `apps/web/src/pages/firm/PortfolioPage.tsx`
  - `CreateFirmDialog.tsx`
  - `NewClientDialog.tsx`
  - `queries.ts` (+ tests)
  - `AppRoutes.tsx`
  - `layout/UserMenu.tsx`
  - `i18n/fr.ts` (`firm`)
  - CSS
- Change:
  - User menu: "Créer mon cabinet" (dialog), or "Portefeuille" for firm members.
  - `/cabinet`: page header with the firm name and "Nouveau dossier client".
  - A table of clients:
    - status chip and sentence;
    - counts;
    - "À payer le 28";
    - collaborators;
    - "Ouvrir le dossier", which switches and lands on `/`.
  - Search by name or MF; sort by status (blocked first).
  - Empty state: invite to create the first client.
  - The new client dialog, after creating, switches to the client and goes to `/ouverture`.
  - Before writing UI code, load `frontend-design` and `design:ux-copy`; follow `docs/design.md`.
- Verify: web tests.
- Tests: W-471 … W-476

## Step 9: Team page and collaborator invitation acceptance ✅

- Files:
  - `pages/firm/TeamPage.tsx`
  - `pages/FirmInvitationPage.tsx` (+ tests)
  - `AppRoutes.tsx`
  - fr.ts
  - CSS
- Change:
  - `/cabinet/equipe`, visible to admins:
    - collaborators, with removal (confirmation names the consequence);
    - invitation links (create, copy, revoke);
    - an assignment grid (clients × collaborators, checkboxes, saved per client).
  - `/invitation-cabinet/:token`: accept with a password or create an account.
  - Collaborators see the team list read-only.
- Verify: web tests.
- Tests: W-481 … W-485

## Step 10: Active company banner and grouped switcher ✅

- Files:
  - `layout/Shell.tsx`
  - `layout/CompanyBanner.tsx` (+ test)
  - `UserMenu.tsx`
  - CSS
- Change:
  - For firm members inside a client company: a slim banner with the company name and MF, and "Portefeuille".
  - The switcher lists the firm's clients under "Cabinet <name>" and other companies under "Autres sociétés".
  - Client actions in the banner: "Retirer du portefeuille" (admin, with a confirmation naming the consequence) and "Inviter le gérant" (admin).
- Verify: web tests.
- Tests: W-491 … W-494

## Step 11: Opening balances page ✅

- Files:
  - `pages/OpeningBalancesPage.tsx` (+ test)
  - `AppRoutes.tsx`
  - `Dashboard.tsx` (checklist link)
  - fr.ts
  - CSS
- Change:
  - `/ouverture`: account picker limited to postable classes 1 to 5, one amount and a side per line, a running total of debits and credits, and the difference.
  - "Enregistrer les soldes d'ouverture" is enabled only when the entry balances and has two lines or more. It creates and posts the OD entry dated the fiscal year's first day.
  - If an entry labelled "Soldes d'ouverture" is already posted, the page shows it instead.
  - The setup checklist's "Saisir ou importer les premières écritures" step gains a link to it.
- Verify: web tests.
- Tests: W-501 … W-505

## Step 12: End-to-end tests and screenshots ✅

- Files:
  - `e2e/tests/firm.spec.ts`
  - `e2e/fixtures/firm.ts`
  - `e2e/tests/screenshots.spec.ts`
- Change:
  - **E-511:** a comptable creates a firm, creates two clients with opening balances, invites a collaborator, assigns them to one client, and the collaborator sees only that client.
  - **E-512:** ending a link removes access immediately (the open tab gets the sign-in page or a 403 on its next call).
  - Screenshots: portfolio light and dark, team page, new client dialog, opening balances, banner, and the portfolio at 390 px.
- Verify: `pnpm test:e2e`; screenshots reviewed.
- Tests: E-511, E-512

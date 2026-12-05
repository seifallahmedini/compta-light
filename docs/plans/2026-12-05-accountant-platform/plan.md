# Plan: accounting firm portfolio ("Pennylane for Tunisia", part A)

## Goal

Let an accounting firm (a cabinet, or an independent comptable) run all its client companies from Compta-light:

- create the firm;
- invite its collaborators;
- create client files with their opening balances;
- decide who works on which client;
- see every client's status on one page.

Today the app only knows single companies with an owner and an accountant. Every later piece needs this firm layer: receipts and requests from the client (B), the client's own invoicing (C).

## Chosen approach

Brainstorm `docs/brainstorm/2026-12-05-accountant-platform.md`, **Option A** (firm portfolio) with a small slice of **E** (an opening balances form for a new client file). Approved by the user ("Go with the recommendation", 2026-12-05).

The technical approach is the one the brief chose:

- **The tenant model stays as it is:** one session is one company, access to a company is a membership row, and RLS is unchanged.
- **A firm layer on the system path** decides which firm staff get an `accountant` membership in which client company.

## Scope

- **Data:** `firms`, `firm_members` (role `admin` or `collaborator`), `firm_clients` (firm ↔ company, `active` or `ended`, at most one active firm per company) and `firm_invitations`. All system path, no access for `app_user`.
- **Create a firm:** a signed-in user creates their firm from the user menu ("Créer mon cabinet") and becomes its admin. One firm per user in this version.
- **Collaborators:** the admin creates a one-time invitation link (same model as company invitations: hashed token, 7 days, single use, link shown once). The collaborator accepts with an existing account or creates one. The admin can remove a collaborator, which also removes their client accesses.
- **Client files:**
  - Any firm member creates a client company from the portfolio: name, MF, first fiscal year.
  - The company is seeded with the chart and journals, its fiscal year is opened, and it is linked to the firm. The creator and the firm admins get an `accountant` membership.
  - The admin assigns or unassigns collaborators per client (creating or deleting memberships and that company's sessions).
  - The admin ends a client link ("Retirer du portefeuille"), which removes every firm staff membership in that company, in one transaction, audited.
- **Inviting the client's gérant:** firm admins (through an active link) may create invitations in a client company, as the owner can today. The gérant joins as `owner`.
- **Portfolio** `/cabinet`: one row per client the user can see (admins: all active clients; collaborators: their assigned clients). Each row shows:
  - the company, its MF and the collaborators assigned;
  - the month to declare and a status: blocked, to do, ready, declared, or no fiscal year;
  - counts: drafts, El Fatoora files waiting, unmatched bank lines;
  - the amount due on the 28th;
  - "Ouvrir le dossier", which switches to the company and lands on its dashboard.

  Rows are built by running the existing dashboard query inside each client's tenant transaction.

- **Team page** `/cabinet/equipe`: the collaborators, invitation links, and a client × collaborator assignment grid.
- **Active company banner:** for firm members, a slim bar under the top bar names the company being worked on, with "Portefeuille" to go back. The switcher in the user menu groups companies under the firm.
- **Opening balances** `/ouverture`: a guided form for the balance-sheet accounts (classes 1 to 5), debit or credit per account. It must balance, and it posts one OD entry, "Soldes d'ouverture", dated the first day of the open fiscal year. It is offered right after a client file is created, and from the setup checklist while no posted entry exists.
- e2e tests and screenshots, light and dark, plus the phone width for the portfolio.

## Out of scope

- Receipts, missing-receipt requests, comments (Option B). Company invoicing, profile, numbering (Option C). Review checklists, tasks (D). Imports from Excel or Sage (the rest of E).
- **Email:** links are still copied by hand, as for company invitations.
- **Linking an existing company to a firm:** a company that invites its comptable through today's invitation stays a plain membership. Attaching it to the comptable's firm is a follow-up.
- **The company leaving a firm** from the company side. In this version only the firm admin ends a link; the gérant can already remove members.
- **Firm sign-up as a separate account type:** firms are created by signed-in users.
- **Several firms per user,** firm roles beyond admin and collaborator, billing.

## Decisions

- **D1. Firms are created by signed-in users.** The creator becomes `admin`. A user belongs to at most one firm (unique `user_id` in `firm_members`). The firm itself is not a tenant: its own books, if any, are a client file like the others.
- **D2. The firm tables live on the system path** (`app.db`). Migration 0028 creates them with `REVOKE ALL ... FROM app_user`, like `users` and `invitations`. Every firm query filters by the session user's firm in code. The tenancy test that lists tenant tables is extended to accept tables with a `tenant_id` that are revoked from `app_user`.
- **D3. Access to a client is still a membership.**
  - Assigning a collaborator inserts `memberships(tenant, user, 'accountant')`, and unassigning deletes it along with that user's sessions on that tenant.
  - Firm admins get a membership in every active client.
  - Ending a link deletes every membership of firm staff in that company (the gérant's `owner` membership stays), and sets `status = 'ended'`.
  - Every change is audited in the client company: new audit actions `firm.client_created`, `firm.access_granted`, `firm.access_revoked`, `firm.client_ended`.
- **D4. Creating a client company** reuses the sign-up seeding, split out of `createTenantWithOwner` into `createTenant(tx, name, mf)`. The route then opens the requested fiscal year through the existing periods code, all in one transaction. It returns the tenant id, and the web switches to it.
- **D5. Permissions.**

  | Action                         | Firm admin  | Collaborator                |
  | ------------------------------ | ----------- | --------------------------- |
  | Invite or remove collaborators | yes         | no                          |
  | Assign or unassign             | yes         | no                          |
  | End a client link              | yes         | no                          |
  | Invite a client's gérant       | yes         | no                          |
  | Create a client file           | yes         | yes (and gets access to it) |
  | See the portfolio              | all clients | own clients                 |

  In a client company, firm staff keep the `accountant` role. "Owner" actions (unlocking a month, removing members) stay the gérant's, except that invitations are also open to firm admins of the active firm.

- **D6. Portfolio rows come from the dashboard query** (`modules/dashboard/queries.ts`), run once per client inside `withTenant(app.db, tenantId)`, one after another in one request. A status is derived in the domain (`portfolioStatus(dashboard)`):

  | Status     | When                                            |
  | ---------- | ----------------------------------------------- |
  | `declared` | month locked                                    |
  | `blocked`  | blockers or VAT warnings                        |
  | `ready`    | open, nothing blocking, deadline within 10 days |
  | `todo`     | open, other cases                               |
  | `no_year`  | no fiscal year for the month                    |

  If the request takes over 1.5 s for 50 clients on the test database, the plan is to cache rows per client for 60 s. Not before.

- **D7. The active company must be unmissable for firm staff:** the banner shows the company name and MF on every page, with "Portefeuille" to go back. Switching goes through the existing `/auth/switch` (a new session), so a stale tab can't post into another company without reloading. The existing session check returns 401 when the session's tenant changed.
- **D8. The opening balances form** uses the existing `/entries` and `/entries/:id/post` APIs. There is no new endpoint. Rules:
  - only postable accounts of classes 1 to 5;
  - one amount per line, as debit or credit;
  - the form shows the difference live and refuses to post until it is 0;
  - the date is the first day of the earliest open fiscal year;
  - journal OD, label "Soldes d'ouverture".

  If such an entry exists already, the page shows it with a link instead of the form.

- **D9. Words.** "Cabinet", "Portefeuille", "Dossier client", "Collaborateur", "Ouvrir le dossier", "Retirer du portefeuille", "Soldes d'ouverture". Statuses read as sentences ("Novembre à déclarer", "Bloqué : 2 brouillons").

- **D10. Firm-only sessions** (added during the build, chosen by the user on 2026-12-05). A firm member can be signed in without a company: `sessions.tenant_id` becomes nullable.
  - Such a session only reaches the firm pages (portfolio, team, new client) and `/auth/me`, `/auth/switch` and `/auth/logout`. Every company route answers `409 NO_COMPANY` ("Ouvrez un dossier client"). RLS is untouched, because `tenantTx` still needs a company.
  - A firm-only session is valid only while the user belongs to a firm.
  - Signing in starts one when the user has no company but has a firm. Accepting a firm invitation does the same. The web sends such a user to `/cabinet`.

## Risks and mitigations

- **A collaborator sees a client they're not assigned to.** Mitigation: access is only a membership (RLS unchanged). Portfolio queries are filtered by the firm link and by assignment. Cross-tenant tests cover an unassigned collaborator, a removed collaborator, an ended link and another firm's admin.
- **Stale access after unassigning or ending a link.** Mitigation: memberships and that tenant's sessions are deleted in the same transaction (precedent: removing a member).
- **Posting into the wrong file.** Mitigation: the banner, an explicit switch, and the session-per-company rule.
- **A slow portfolio for large firms.** Mitigation: a timing test with 50 clients, and caching only if needed (D6).
- **The system path bypasses RLS.** Mitigation: every firm query goes through one repository (`firmsRepo`) that takes the session user's firm id, and is reviewed in the security review.

## Open questions

The defaults are chosen; change them at the plan gate if needed.

1. Should collaborators also be able to invite the client's gérant? Default: no, admins only.
2. When a link ends, should the firm keep read-only access to declared months? Default: no access, nothing kept (the company owns its data).
3. Should the portfolio show the amount due on the 28th? Default: yes, it's already computed. Cash and receivables stay on the client's dashboard.
4. Should a firm admin be able to create a client file without becoming its member? Default: no, admins see all clients.

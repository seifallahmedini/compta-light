# Brainstorm: Accounting system MVP for Tunisian SMEs

_Date: 2026-12-04 · Step 1 of the agentic SDLC (brainstorm) · No code written_

## Goal

Build a standalone, multi-company SaaS that lets a Tunisian SME (and the external accountant who works with it) keep compliant books under the Tunisian Système Comptable des Entreprises (SCE) and prepare monthly tax filings, without the cost and weight of Sage or Odoo.

Why now:

- Since 1 January 2026, Finance Law 2026 (art. 53) has extended mandatory e-invoicing to service companies under the régime réel. That puts hundreds of thousands of taxpayers into a structured, digital invoice flow (TEIF XML via El Fatoora/TTN) that an accounting tool can consume.
- The rollout has been bumpy (requests to postpone, a simplified TTN web portal launched 15 Sept 2026), and penalties can reach 50,000 TND a year. SMEs need help and are worried about getting it wrong.
- The main local SaaS player, Swiver, describes itself as invoicing and commercial management, **not accounting**. That leaves room for a lightweight bookkeeping product.

## Chosen stack (decided 2026-12-04)

| Layer                    | Choice                                                            |
| ------------------------ | ----------------------------------------------------------------- |
| Database                 | **PostgreSQL**                                                    |
| API                      | **Fastify** (Node.js, TypeScript)                                 |
| Front end                | React + TypeScript + Vite (same as TitanCoreHub)                  |
| Data access & migrations | **Drizzle ORM + drizzle-kit**                                     |
| Front-end unit tests     | **Vitest** (+ React Testing Library)                              |
| End-to-end tests         | **Playwright**                                                    |
| Language everywhere      | TypeScript, with domain types and Zod schemas in a shared package |

Choices to settle in the plan step (suggested defaults):

- **Monorepo:** pnpm workspaces with `apps/api`, `apps/web`, `packages/domain` (shared types, Money, tax rules), `e2e/`.
- **Schema validation:** Zod with `fastify-type-provider-zod`, so one schema gives runtime validation, TypeScript types and OpenAPI docs, and is shared with the front end.
- **Data access: Drizzle (decided).** Notes for the plan step:
  - Map money columns as `numeric(18,3)`, which Drizzle reads back as strings by default. Convert them to `Money` at the repository boundary; never use `Number()`.
  - Generate migrations with drizzle-kit, and review the SQL before applying it.
  - Ledger triggers (balanced entries, no edits to posted lines) and row-level security policies go in hand-written SQL migrations alongside the generated ones.
  - Run every tenant-scoped query inside `db.transaction()`, after `set_config('app.tenant_id', …, true)` so RLS sees the tenant.
- **API tests:** Vitest as well, using Fastify's `inject()` for route tests, and Testcontainers (real PostgreSQL) for repository and ledger tests. That gives one test runner for the whole repo.
- **PDF reports:** pdfmake or Playwright's `page.pdf()` from an HTML template (replaces QuestPDF).
- **TEIF later:** parse with `fast-xml-parser`. If outbound signing is ever needed, `xadesjs` handles XAdES.

## Context from the codebase

**Greenfield: there is no existing repo, so the explorer had nothing to scan.** What carries over from TitanCoreHub is ideas, not code:

| From TitanCoreHub                                                            | In this product                                                                                                                |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Clean Architecture layering (Core / UseCases / Infrastructure / Web)         | Same idea in TS: `packages/domain` (pure logic, no I/O) → use-case functions → Fastify routes and DB adapters                  |
| MediatR + FluentValidation                                                   | Plain use-case functions + Zod; no mediator needed                                                                             |
| React + TypeScript + Vite front end                                          | Unchanged                                                                                                                      |
| `Money` value object, TVA logic, SmartEnum statuses                          | Rewritten in TS. `Money` **must use 3 decimals (millimes)**; TVA must support 19 / 13 / 7 / 0 % and exempt lines per line item |
| QuestPDF                                                                     | pdfmake or HTML → PDF                                                                                                          |
| SQLite                                                                       | PostgreSQL (multi-tenant, RLS, `numeric`)                                                                                      |
| CLAUDE.md + TODO.md vertical-slice backlog, one task = one loop = one commit | Same way of working                                                                                                            |

The TEJ i20 declaration you did (mixed 19 % / 0 % lines, timbre fiscal outside the TVA base) is a good real-world test case for the TVA engine.

## Outside research

**Regulation**

- **SCE (loi 96-112 of 30 Dec 1996):** applies to all non-listed Tunisian companies. Its chart of accounts has 7 classes (capital, fixed assets, inventory, third parties, cash, expenses, revenue), with decimal numbering close to the French PCG. ([CMF – loi 96-112](https://www.cmf.tn/sites/default/files/pdfs/reglementation/textes-reference/loi_96-112_301296_fr.pdf), [Tanitjobs overview](https://www.tanitjobs.com/blog/1044/emploi-comptable-daf-controleur-gestion-finance-tunisie-2026/))
- **TVA:** standard 19 %, reduced 13 % and 7 %. Filed monthly, due by the 28th. Records must be kept for 10 years. Policy direction is to phase out 13 %, and Finance Law 2026 moved some items between rates, so **rates must be data, not code**. ([PwC](https://taxsummaries.pwc.com/Tunisia/Corporate/Other-taxes))
- **Timbre fiscal:** 1 TND per invoice historically. Since 2026, large retail stores use a sliding scale (1 / 1.5 / 2 TND). ([Managers.tn](https://managers.tn/2026/03/23/commercants-fournisseurs-agriculteurs-3-nouvelles-regles-fiscales-qui-vous-concernent-directement/))
- **Mandatory invoice fields:** date, client identity and tax ID, supplier tax ID, description, price excl. TVA, TVA rates and amounts, suspended tax. ([Tuniscope, MoF clarification](https://www.tuniscope.com/article/423074/business/economie/facturation-electronique-132422))
- **What's next:** a unified tax account is planned for Q1 2027. ([Tuniscope](https://www.tuniscope.com/article/444195/actualites/societe/tunisie-172810))

**E-invoicing (El Fatoora / TTN)**

- CTC model since 2016. Invoices are TEIF XML, signed client-side (TunTrust/ANCE certificate, XAdES), then validated and archived by TTN. TTN forwards copies to the Ministry of Finance. ([Infor docs](https://docs.infor.com/locally/2026.x/en-us/lclolh/lcllsppov/dsl1644471064246.html), [Noqta TEIF spec guide](https://www.noqta.tn/tutorials/format-teif-specifications-techniques-tunisie-2026))
- TEIF versions in the wild: 1.8.8 / 1.8.9 / "2.0" in Odoo modules. Expect version drift.
- **Inbound is the easy win:** suppliers' signed TEIF XML can be parsed to create purchase entries automatically (an Odoo inbound-parser module does exactly this). There is also an open-source PHP TEIF validator that replaces the reference Java validator, which is useful as a reference implementation. ([Odoo inbound](https://apps.odoo.com/apps/modules/19.0/l10n_tn_teif_inbound), [tn-einvoice-validator](https://packagist.org/packages/ayoubgaouet/tn-einvoice-validator))
- **Outbound is the hard part:** signing plus TTN submission. Vendors advertise TunTrust/ANCE homologation as a selling point (Sage, and Swiver since Sept 2026). ([Sage TN](https://www.sage.com/fr-ma/logiciels-comptabilite/facturation-electronique/tunisie/), [AllAfrica on Swiver](https://fr.allafrica.com/stories/202609170527.html))

**Competitors**

- **Swiver** (Tunis): invoicing, payments, stock, clients/suppliers. Explicitly not an accounting tool. Partnered with Attijari and the Compagnie des Comptables. Now ANCE-approved for e-invoicing.
- **Sage 100 / Sage TN:** established, desktop-heavy, homologated e-invoicing.
- **Odoo + local modules:** full ERP. TTN modules cost around $420, and setup needs a partner.
- Rough market pricing for accounting SaaS in Tunisia: **50–200 TND per user per month** (vendor blog, indicative only). ([Kolonell](https://kolonell.com/fr/blog/logiciel-metier-cabinet-comptable-tunis-tnd-2026))

**Ledger engineering practices**

- Use an append-only double-entry ledger: each journal entry must balance (debits = credits), balances are derived from entries, and corrections are made by reversing entries, never by editing. ([Modern Treasury – immutability](https://www.moderntreasury.com/journal/enforcing-immutability-in-your-double-entry-ledger), [Formance – how not to build a ledger](https://dev.to/formance/how-not-to-build-a-ledger-cfg))
- Minimal model: `Account` (with a parent for the SCE hierarchy), `JournalEntry`, `EntryLine`, plus a "reverses" link between entries. Enforce balance both in the database and in the domain.

## Options

### Option A: "Compta-light": ledger core + monthly tax prep ⭐

- **How it works:** a multi-company workspace with the SCE chart of accounts pre-loaded. Journals: Ventes, Achats, Banque, Caisse, OD. Entries come from three sources: (1) manual entry with templates, (2) **import of supplier TEIF XML**, which creates a purchase entry with TVA déductible split by rate, (3) bank statement CSV import with simple matching. Outputs: grand livre, balance, journal listings, **monthly TVA summary** (collected vs deductible, by rate), list of retenues à la source, period close/lock. The owner and their external accountant are both invited users.
- **Pros:** a real accounting product, positioned where Swiver isn't. Rides the e-invoicing wave by _consuming_ TEIF without needing homologation. Fits your IFRS/finance background.
- **Cons:** you have to get accounting correctness right. Sales invoices still come from elsewhere, or are typed in.
- **Effort:** M (about 6–8 vertical slices)

### Option B: Invoicing-first with auto-posting (e-invoice outbound included)

- **How it works:** create sales invoices → generate TEIF → sign (TunTrust/DigiGo) → submit to TTN → auto-post to the ledger. Reports as in A.
- **Pros:** covers the most urgent pain point (the compliance deadline) and plays to TitanCoreHub's invoicing strengths.
- **Cons:** goes head-on against Swiver and Sage, who are already homologated. Signing, certificates, TTN sandbox access and homologation are slow and outside your control, and could block the MVP for months.
- **Effort:** L

### Option C: Declarations co-pilot (thin)

- **How it works:** no full ledger. Import sales and purchase data (TEIF XML, CSV, Swiver export) → compute the monthly TVA and RS figures → produce retenue certificates and a ready-to-type summary for the tax portal.
- **Pros:** fastest to validate (a few weeks). A sharp, easy-to-explain value proposition.
- **Cons:** small moat, and the data model would have to be redone if it grows into accounting. Unified tax account changes in 2027 could make parts of it obsolete.
- **Effort:** S

## Risks

- **Regulatory churn:** TVA rates, timbre rules and TEIF versions all changed in 2026. Keep tax rules as versioned, dated data (`TaxRate` with `validFrom`/`validTo`).
- **Correctness and liability:** wrong numbers on a TVA return hurt the customer. Mitigations: invariants (balanced entries, locked periods), golden-file tests from real cases (e.g. the i20 mixed-rate invoice), and a disclaimer plus accountant-review workflow.
- **Money precision (bigger risk in Node):** TND has 3 decimals, and JavaScript `number` is a float, so `0.1 + 0.2` is already wrong. Store amounts as `numeric(18,3)` in PostgreSQL. In TypeScript, either hold integer **millimes as `bigint`** or use `decimal.js`. Never let a raw `number` hold money; add a lint rule and a `Money` type that blocks it. Configure the Postgres driver to return `numeric` as a string, not a float.
- **Multi-tenancy and data protection:** tenant isolation from day one, using a `tenant_id` column plus PostgreSQL row-level security set per request in a Fastify hook. Personal data falls under INPDP; consider where the data is hosted.
- **Ledger invariants in the database:** enforce balanced entries with a deferred constraint trigger, and enforce immutability by revoking UPDATE/DELETE on posted lines. Don't rely only on application code.
- **E2E test data:** Playwright runs need isolated tenants and seeded data per test (a seed API or direct DB fixtures), or the tests become flaky.
- **Competition and distribution:** Swiver has bank and accountant-network partnerships. A solo founder needs a channel (accounting firms are the natural one).
- **Homologation (if Option B):** timeline unknown and out of your control.

## Open questions

1. **Primary user:** the SME owner doing their own books, or the external accountant (expert-comptable) working on the SME's file? That changes the UX a lot.
2. **Segment:** service companies under the régime réel (newly obliged in 2026), traders, or both?
3. Should **sales invoicing** be in the MVP (typed in, no TTN), or only imported?
4. **Year-end:** do états financiers (bilan, état de résultat) belong in the MVP or v2?
5. **Languages:** French only first, or French + Arabic (RTL) from day one?
6. **Hosting:** does data need to stay in Tunisia (local cloud) or is EU hosting acceptable to target customers?
7. **Pricing hypothesis** to test: e.g. 49–99 TND per company per month?
8. Will **TitanCore SUARL be customer #1** (dogfooding)?

## Recommendation (tentative)

**Option A**, with Option C's monthly TVA summary as the headline feature. The ledger is the product's moat and doesn't depend on TTN homologation. Importing inbound TEIF gives an immediate "wow" (supplier invoices post themselves). Outbound e-invoicing (Option B) can come later as a module, or through integration with an approved signer. Start by dogfooding on TitanCore SUARL's own books.

Suggested MVP slices (for the plan step):

1. Foundation (pnpm monorepo, Fastify + PostgreSQL + migrations, tenants, users, auth, Vitest + Playwright wired into CI)
2. SCE chart of accounts + fiscal years/periods
3. Journal entries (balanced, immutable, reversals)
4. Ledger reports (grand livre, balance)
5. TEIF inbound import → purchase entries
6. Bank CSV import + matching
7. Monthly TVA/RS summary + period lock
8. Polish (PDF exports, accountant invite)

## Decision (2026-12-04)

**Option A chosen**, on the stack above (PostgreSQL, Fastify, Drizzle, React/Vite, Vitest, Playwright).
Working assumption for the main user, since it wasn't specified: the **SME owner** is the primary user, and their **external accountant** is invited into the same workspace. This can be revisited in the plan step.

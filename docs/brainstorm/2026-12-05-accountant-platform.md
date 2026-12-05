# Brainstorm: make Compta-light work like Pennylane for Tunisia

_2026-12-05. Ship flow `accountant-platform`, branch `feature/accountant-platform`._

## Goal

One platform where an **accounting firm** (cabinet, or an independent comptable) produces the books of **all its client companies**, and each **company** sends its documents, issues invoices and watches its cash. Everything the company does feeds the firm's bookkeeping, with no export and no re-keying. Today Compta-light is one shared file per company, with no firm above it.

## Context from the codebase

- **Tenancy is per company and per session.**
  - `tenants` holds only name, MF and creation date.
  - `memberships` links a user to a company as `owner` or `accountant` (core.ts).
  - Each session is bound to one tenant. `tenantTx` sets `app.tenant_id` and the `app_user` role, and RLS does the rest.
  - `POST /auth/switch` starts a new session on another company, and the user menu already lists the user's companies.
- **Nothing models a firm.**
  - There is no firm table, no firm role and no staff assignment.
  - A signed-in user cannot create a company: `createTenantWithOwner` is tied to sign-up, and sign-up refuses an existing email.
  - Invitations are owner-only, per company, with a link copied by hand (no email).
- **Cross-company reads have a precedent.**
  - The system path (`app.db`, which RLS doesn't apply to because RLS is not FORCEd) is used for users, memberships, invitations and audit, always filtered by tenant in code. `listMemberships` already lists a user's companies.
  - The new dashboard query (`modules/dashboard/queries.ts`) relies on RLS. It can produce a status row per client only if it runs once per client inside `withTenant`.
- **Roles barely differ.**
  - The accountant can do everything except invite, remove members and reopen a month.
  - The navigation is identical for both roles, and fully bookkeeping-oriented.
- **Company side, what's missing:**
  - **Invoicing:** no company address, logo or bank details; no invoice numbering. `journal_sequences` is the precedent for gap-free numbers. PDFs use pdfmake with standard fonts only, and URLs are blocked. There is no email.
  - **Receipts:** files live in `imports` (bytea, kinds `teif`/`bank`, at most one draft entry each, content immutable). There is no attachment linked to entries or bank lines.
- **Constraints:**
  - Every tenant table gets RLS and a policy in a hand-written migration, and the tenancy test checks it.
  - Audit actions form a closed list.
  - The ledger is immutable, with the declared-month rule.
  - Tests come first.

## Outside research

- **Pennylane, firm side** (vendor pages):
  - A portfolio with per-file progress and deadlines.
  - Pre-processing (collection, lettering, controls).
  - Revision by cycle with checklists and three review levels.
  - One-click reminders for missing receipts.
  - Rights per collaborator.
  - Later, internal management: tasks, time, billing.

  Sources: [production](https://www.pennylane.com/fr/expert-comptable/production-comptable), [revision](https://www.pennylane.com/fr/blog/produit/guide-revision-pennylane), [gestion interne](https://www.pennylane.com/fr/expert-comptable/gestion-interne).

- **Pennylane, company side:**
  - One upload point, a mobile app, OCR and duplicate detection.
  - A home page listing the accountant's document requests and transactions without a receipt.
  - Clients like seeing sales, purchases, cash and the result to date "sans avoir à demander". ([client interface](https://www.pennylane.com/fr/blog/produit/nouveautes-interface-client); partner-firm blogs, biased.)
- **What firms say matters most:** one shared file with no export, pre-entry from bank data and receipts, chasing missing receipts, and closing in the same tool. Criticisms: lock-in (the vendor owns the client relationship) and no payroll.
- **Onboarding a client file:**
  - **Dext:** "Add client", then tick which colleagues have access, then optionally invite the client. The client can also send documents to the file's email address without logging in. ([Dext help](https://help.dext.com/en/s/article/How-to-add-a-client-account))
  - **Xero HQ:** the firm creates the client record, or links an organisation the client already has. ([Xero PDF](https://brandfolder.xero.com/8HSCTPAX/at/ztgp6vgbgtcq532hk65g4g/onboarding-a-client-best-practice.pdf))
  - **QuickBooks Online Accountant:** an admin ticks which clients each team member sees. "Back to practice" returns to the firm view. ([QBOA](https://quickbooks.intuit.com/learn-support/en-us/help-article/manage-client/find-missing-client-companies-quickbooks-online/L84C3tcL8_US_en_US))
  - **Tiime:** free for the firm when its clients use the free plan; firms pay for production modules.
- **Pricing models:** about 8 € per file per month for production (Pennylane 2024, unverified), clients paying their own plans, or bundles of files (Dext).
- **Tunisia:** the comptables' body (CCT/Ordre des comptables) serves small companies, and OECT experts-comptables do audits. Most SARL/SUARL are below the statutory-audit thresholds (2 of: 100k TND balance sheet, 300k TND turnover, 10 employees), so **small firms and independent comptables are the beachhead**. No data was found on portfolio size, the tools firms use or how they collect documents. **About ten interviews are needed.**
- **Sales invoices** (Code TVA art. 18-II):
  - Required: date, the buyer's name, address and MF, the seller's MF, a description, the price before tax, and the TVA rates and amounts.
  - Numbering must be uninterrupted. Software users file a copy of the program with the tax administration.
  - Timbre: 1 DT in general (graduated scale for very large stores from 2026).
  - The current rules for credit notes (avoirs) are not clear: check with a tax adviser.
- **Receipts:** mobile photo plus email-in plus bulk upload, and a list of "transactions without a receipt" that drives reminders. OCR is optional at first (Mistral OCR ≈ $2–4 per 1,000 pages, Arabic quality unverified).
- **Pitfalls:**
  - Cross-company data leakage.
  - Access not revoked immediately when a firm link ends.
  - Staff posting into the wrong file (the active company must be unmissable).
  - Onboarding quality (opening balances, mappings).
  - Who owns the data: the company should be able to change firms.

**Conflict resolved.** The researcher's model moves RLS onto a computed access function (firm link + assignment). The codebase already gives a precise, tested rule: one session = one company, and access = a membership row. The lower-risk path keeps that rule. The firm layer sits on the system path and decides who gets a membership in which client company. Staff assignment then simply means creating or removing memberships, and RLS stays unchanged.

## Options

### Option A: Firm portfolio (the foundation)

- **How it works:**
  - New tables:
    - `firms`;
    - `firm_members` (admin or collaborator);
    - `firm_clients` (firm ↔ company, active or ended, at most one active firm per company).
  - A firm admin or collaborator can create a client company while signed in. The company is seeded with the chart and journals.
  - The admin assigns collaborators to clients, which creates or removes `accountant` memberships.
  - A **"Portefeuille" page** shows one row per client, built by running the dashboard query per client:
    - month to declare and its status;
    - drafts;
    - El Fatoora files waiting;
    - unmatched bank lines;
    - next deadline.

    Clicking a row opens that file.

  - A firm-wide switcher and an unmissable company banner. The client company's owner is invited from the firm.
- **Pros:** every later option depends on it. Low RLS risk, because it reuses memberships. It immediately serves the channel that worked for Pennylane.
- **Cons:** nothing new for the company owner yet. Building the portfolio costs one transaction per client (fine up to a few hundred files).
- **Effort:** M.

### Option B: A + client collaboration (receipts and requests)

- **How it works:** on top of A:
  - Receipts (PDF or photo) uploaded by the company, from a phone too, and attached to bank lines or entries.
  - Firm requests: "receipt missing for this payment".
  - A home page for the owner listing the firm's requests.
  - A comment per transaction.
  - Email-in later, once email exists.
- **Pros:** the heart of Pennylane's value; it saves the firm the most time.
- **Cons:** needs file storage beyond `imports`, image handling and size limits. Without email, notifications stay in the app.
- **Effort:** L.

### Option C: A + company invoicing

- **How it works:** on top of A:
  - A company profile (address, RIB, logo).
  - Gap-free numbering per company and year.
  - Invoices compliant with art. 18-II, as a server PDF.
  - Credit notes referencing the original invoice.
  - Each invoice is posted into the sales journal automatically.
- **Pros:** the strongest reason for owners to use the tool (the Tiime strategy: free invoicing that brings the firm in). It reuses the invoice view.
- **Cons:** legal surface (numbering, credit notes, filing the program with the tax administration), and it needs email to send invoices.
- **Effort:** L.

### Option D: Supervision and revision

- **How it works:** checklists per cycle, a review/sign-off status per month, and staff tasks.
- **Pros:** valuable for larger firms.
- **Cons:** overkill for the beachhead (small firms and solo comptables).
- **Effort:** L.

### Option E: Onboarding a client file

- **How it works:** import opening balances, and the third parties and chart, from an Excel or Sage export, with saved account mappings.
- **Pros:** onboarding quality decides adoption (Pennylane's lesson); today opening balances are typed as an OD entry.
- **Cons:** export formats from local tools are unknown until firms send samples.
- **Effort:** M.

## Risks

- **Data leaking across clients:** firm queries on the system path must filter by the user's firms. Cross-tenant tests are needed (a collaborator who isn't assigned sees nothing).
- **Wrong-file postings:** the active company must be shown everywhere, and switching must be explicit.
- **Ending a firm link:** memberships and sessions must be removed in the same transaction, and audited.
- **Data ownership:** the company owns its file and can leave the firm. The plan must say what the firm keeps (nothing, or a read-only export).
- **Market unknowns:** portfolio size, current tools and willingness to pay are unverified. Interviews should run in parallel with the build.
- **Scope:** this is several ship flows. Each option should be its own PR.

## Open questions

1. Firm sign-up: is a firm a new kind of account at sign-up ("Je suis un cabinet"), or can an existing accountant user create a firm from the menu?
2. Can a company be linked to a firm that didn't create it (the company invites its existing comptable)? Default: yes, through the existing invitation, which then attaches the firm.
3. Firm roles: is admin + collaborator enough for now (no reviewer or partner)?
4. When a company leaves a firm: does the firm keep read-only access to closed years, or nothing?
5. Should the portfolio show any figures (cash, VAT to pay), or statuses only?
6. Pricing: per file paid by the firm, or a free company plan? (This doesn't block A.)

## Recommendation (tentative)

**Option A now, then B, then C, with a small slice of E inside A (creating a client file with its opening balances typed in a form).**

A is the foundation every other piece needs, it carries the least risk (RLS stays as it is), and it gives firms the portfolio they'll judge the product on. B is the next ship flow because it's where firms save time. C follows once email and the company profile exist. D waits for larger firms.

The user makes the final call.

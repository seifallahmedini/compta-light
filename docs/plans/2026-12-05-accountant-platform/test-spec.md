# Test spec: accounting firm portfolio

## Unit tests

| ID    | Step | Behaviour          | Input                                  | Expected                                                    |
| ----- | ---- | ------------------ | -------------------------------------- | ----------------------------------------------------------- |
| U-401 | 1    | Declared month     | declaration.status locked              | `declared`                                                  |
| U-402 | 1    | Blocked            | open, 2 drafts in month                | `blocked`, parts mention 2 drafts                           |
| U-403 | 1    | Warnings block too | open, warnings 1                       | `blocked`                                                   |
| U-404 | 1    | Ready / to do      | open, clean, 8 days left; then 20 days | `ready`; `todo`                                             |
| U-405 | 1    | No fiscal year     | status none                            | `no_year`                                                   |
| U-406 | 1    | Client input       | MF "1234567/a/m/000", year 2027        | MF normalised; invalid MF or year outside 2000–2100 refused |

## Integration tests

| ID    | Step | Behaviour                              | Expected                                                                                                            |
| ----- | ---- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| I-411 | 2    | Firm tables hidden from the app role   | `select` on each firm table as `app_user` fails (permission denied)                                                 |
| I-412 | 2    | Tenancy guard                          | tenancy suite passes, with firm_clients and firm_invitations listed as system-path tables                           |
| I-421 | 3    | Create a firm                          | 201; creator is admin; `/auth/me` shows the firm                                                                    |
| I-422 | 3    | One firm per user                      | second `POST /firms` → 409 `ALREADY_IN_FIRM`                                                                        |
| I-423 | 3    | Read my firm                           | members and active clients only (ended ones hidden)                                                                 |
| I-424 | 3    | No firm                                | `GET /firm` → 404                                                                                                   |
| I-425 | 3b   | Firm member without a company signs in | login → 200, session without company; `/auth/me` has `tenant: null`, `role: null` and the firm                      |
| I-426 | 3b   | Company routes refused                 | firm-only session on `/entries`, `/dashboard` → 409 `NO_COMPANY`; `/firm` → 200                                     |
| I-427 | 3b   | Opening a client                       | `/auth/switch` to a company where the user has a membership → company session                                       |
| I-428 | 3b   | No firm, no company                    | login → 403 `NO_MEMBERSHIP` (unchanged); a firm-only session whose user left the firm → 401                         |
| I-431 | 4    | Invite a collaborator                  | admin gets a link; collaborator → 403                                                                               |
| I-432 | 4    | Accept, new account                    | account created, member as collaborator, session started                                                            |
| I-433 | 4    | Accept, existing account               | wrong password → 401; right → joined                                                                                |
| I-434 | 4    | Single use, expiry, revoke             | second use, expired, revoked → 410                                                                                  |
| I-435 | 4    | Already in a firm                      | accepting → 409                                                                                                     |
| I-436 | 4    | Remove a collaborator                  | their client memberships and those sessions gone; admin cannot remove self                                          |
| I-441 | 5    | Create a client file                   | tenant seeded (chart, journals), fiscal year open, link active, creator and admins members, audit row in the client |
| I-442 | 5    | Collaborator creates                   | collaborator gets access; other collaborators don't                                                                 |
| I-443 | 5    | Validation                             | bad MF → 400 (the API's validation status); not in a firm → 404                                                     |
| I-444 | 5    | Sign-up unchanged                      | sign-up still creates a seeded company with its owner                                                               |
| I-451 | 6    | Assign                                 | collaborator gets a membership; can switch to the client                                                            |
| I-452 | 6    | Unassign                               | membership and that tenant's sessions removed; their next call on it → 401                                          |
| I-453 | 6    | Only admins assign                     | collaborator → 403                                                                                                  |
| I-454 | 6    | Another firm's client                  | admin of firm X assigning on firm Y's client → 404                                                                  |
| I-455 | 6    | End a link                             | status ended; staff memberships and sessions removed; the gérant's owner membership stays; audit row                |
| I-456 | 6    | Invite the gérant                      | firm admin can create an owner invitation in the client; collaborator → 403; after the link ends → 403              |
| I-457 | 6    | One active firm per company            | linking a company already active in another firm is impossible (unique index)                                       |
| I-458 | 10   | Ending from inside the client          | the admin's own session moves to the firm only (`/auth/me` works, no company); other staff sessions end             |
| I-461 | 7    | Admin portfolio                        | all active clients, each with status, counts and toPay from its own data                                            |
| I-462 | 7    | Collaborator portfolio                 | only assigned clients                                                                                               |
| I-463 | 7    | No leakage                             | counts of client A unaffected by drafts in client B; another firm's clients never listed                            |
| I-464 | 7    | Ended clients                          | not listed                                                                                                          |
| I-465 | 7    | Not in a firm                          | 404                                                                                                                 |
| I-466 | 7    | Timing                                 | 50 clients with a few entries each → under 1.5 s on the test database                                               |

## Web tests

| ID    | Step | Behaviour             | Expected                                                                 |
| ----- | ---- | --------------------- | ------------------------------------------------------------------------ |
| W-471 | 8    | Create a firm         | menu → dialog → firm created → lands on `/cabinet`                       |
| W-472 | 8    | Portfolio rows        | one row per client, status chip and sentence, counts, "À payer le 28"    |
| W-473 | 8    | Order and search      | blocked first; search by name or MF filters                              |
| W-474 | 8    | Open a file           | "Ouvrir le dossier" calls `/auth/switch` and lands on `/`                |
| W-475 | 8    | New client            | dialog validates MF, creates, switches, lands on `/ouverture`            |
| W-476 | 8    | Empty portfolio       | says how to start, with "Nouveau dossier client"                         |
| W-477 | 3b   | Firm-only session     | `/auth/me` with `tenant: null` → the app goes to `/cabinet`              |
| W-481 | 9    | Team list             | collaborators with roles; admin sees remove and invite                   |
| W-482 | 9    | Invitation link       | created once, copyable, revocable                                        |
| W-483 | 9    | Assignment grid       | ticking saves for that client; toast uses the verb                       |
| W-484 | 9    | Remove confirmation   | names the person and says they lose access to their clients              |
| W-485 | 9    | Accept page           | existing account (password) and new account paths                        |
| W-491 | 10   | Banner shown          | firm member in a client company sees name, MF, "Portefeuille"            |
| W-492 | 10   | Banner hidden         | plain owner without a firm sees no banner                                |
| W-493 | 10   | Grouped switcher      | firm clients grouped under the firm                                      |
| W-494 | 10   | End link confirmation | names the company and the consequence; on confirm, back to the portfolio |
| W-501 | 11   | Accounts limited      | picker shows only postable classes 1–5                                   |
| W-502 | 11   | Balance check         | difference shown live; button disabled until 0 and two lines             |
| W-503 | 11   | Saves and posts       | creates OD on the fiscal year's first day, posts it, shows confirmation  |
| W-504 | 11   | Already done          | existing opening entry shown with a link, no form                        |
| W-505 | 11   | Checklist link        | setup checklist links to `/ouverture` while no entry is posted           |

## End-to-end

| ID    | Step | Scenario                                                                                                                                 |
| ----- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| E-511 | 12   | Firm, two clients with opening balances, a collaborator assigned to one: the collaborator's portfolio and switcher show only that client |
| E-512 | 12   | Ending a link: the collaborator's open tab is signed out of that company on its next action                                              |

## Edge and error cases

- A user who is a gérant of their own company and creates a firm: their company is not a client unless they create it as one. The switcher shows it under "Autres sociétés".
- The only admin cannot leave or be removed (there must always be one admin).
- An invitation accepted by a user signed in as someone else: the accept page signs into the invited account (same as company invitations).
- A collaborator removed while on a client page: the next request gets 401 and the sign-in page.
- MF already used by another company: allowed (MFs aren't unique across tenants today). A note in the dialog if the firm already has a client with that MF.
- Opening balances with amounts on both sides of one line: refused. A zero amount: the line is ignored.
- A fiscal year already holding posted entries before the opening entry: the opening entry still dates to the first day (allowed unless that month is locked; the API error is shown).

## Manual QA checks

- `pnpm dev`, then:
  1. sign up a comptable;
  2. create a firm;
  3. create three clients (one with opening balances, one with a draft, one declared);
  4. invite a collaborator in a private window;
  5. assign them one client;
  6. check what each sees;
  7. end one link.
- Check that the banner is always visible inside client files, and that switching from one tab doesn't leave another tab posting into the wrong file.
- Screenshots for the PR, light and dark:
  - `firm-portfolio-*`
  - `firm-team-*`
  - `firm-new-client`
  - `opening-balances-*`
  - `firm-banner`
  - `firm-portfolio-mobile`

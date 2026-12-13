# Design direction: Compta-light

_Sixth pass (2026-12-04): new type pairing and UX tools (command bar, toasts, collapsible chart). Fifth pass (2026-12-04), after user feedback that the earlier looks (ruled paper, navy frame, dark glass, ClearCompany coral on cream) didn't look good. The user allowed colour changes and asked for better UX. Every later UI step reads this first and stays consistent with it._

## Subject, audience, job

- **Subject:** bookkeeping for Tunisian SMEs under the SCE: journals, the grand livre, the balance, the monthly TVA return.
- **Audience:** the company owner (not an accountant) and their external accountant (fast, keyboard-first, reads numbers all day).
- **Job of every screen:** make the next useful action obvious and let people read and enter numbers without mistakes.

## Direction: "clear ledger", a precise professional tool

The previous passes leaned on effects (glass, glows, gradient halos, big calendars). This one gets its quality from precision instead:

- **Solid surfaces and crisp 1px lines**, with soft shadows only where something sits above the page (cards slightly, menus and the ledger sample more). No glass, no glow, no gradients.
- **One confident blue** for action and "where you are" (primary button, current nav item, next step, progress, today). **Coral is reserved for the TVA due date**: one small, meaningful touch of the ClearCompany coral.
- **Type pairing** (sixth pass):
  - **Instrument Sans** (variable) for the interface and tables: slightly narrow, crisp at 13–15px, with true tabular figures and full French coverage. It fits more of a 601-row chart on screen than Geist did.
  - **Bricolage Grotesque** (variable, optical sizes) for page titles, the brand, modal and empty-state titles, the TVA countdown and the class rows of the chart. Its slightly ink-trapped, characterful shapes give the app a voice without decoration; titles use tight tracking (-0.025 to -0.04em).
  - Both were checked for the `tnum` feature, so amounts and account codes align in columns.
- **Accounting conventions:** amounts right-aligned with tabular figures; a final total sits on a double rule; "Équilibrée" in green.
- **Density with air:** a 13–15px UI scale, generous card padding, a 1200px content width.

## Themes

- Light (default) and dark, with an **Auto / Clair / Sombre** switch (on sign-in pages, and in the account menu). The choice is stored in `localStorage['compta-theme']` and applied before first paint by an inline script in `index.html`.
- Tokens live in `:root` (light) and `:root[data-theme='dark']`. Components only use tokens.

## Tokens

| Token                                | Light                           | Dark                            | Use                                           |
| ------------------------------------ | ------------------------------- | ------------------------------- | --------------------------------------------- |
| `--bg`                               | `#F6F7F9`                       | `#0D0F13`                       | Page background                               |
| `--surface` / `--surface-2`          | `#FFFFFF` / `#F2F4F7`           | `#15181E` / `#1B1F26`           | Cards, sidebar / subtle fills                 |
| `--border` / `--border-strong`       | `#E4E7EC` / `#D0D5DD`           | `#262B34` / `#353B46`           | Hairlines / inputs                            |
| `--text`                             | `#101828`                       | `#F2F4F7`                       | Primary text                                  |
| `--text-soft` / `--text-faint`       | `#475467` / `#667085`           | `#B0B8C4` / `#8D96A5`           | Secondary / tertiary                          |
| `--primary`                          | `#2B59C3` (white text 6.3:1)    | `#5B84EA` (dark text 5.4:1)     | Action, current, progress                     |
| `--primary-text`                     | `#2B59C3`                       | `#8AA8F2`                       | Links, active nav                             |
| `--deadline` / `--deadline-text`     | `#E0562F` / `#B4411F`           | `#F2794F` / `#F59A79`           | TVA due date marker / text                    |
| `--success`, `--danger`, `--warning` | `#067647`, `#B42318`, `#B54708` | `#47CD89`, `#F97066`, `#FDB022` | Done/balanced, errors, cautions               |
| Radii                                | 6 · 8 · 12                      | same                            | Small controls · inputs/buttons · cards/menus |

Contrast (checked): all text tokens pass AA on their backgrounds in both themes (lowest: light `--text-faint` on `--bg`, 4.6:1).

## Layout

```
┌──────────────┬─────────────────────────────────────────────────────┐
│ ▣ Compta     │                                   (UE) Seif Allah ▾ │  ← sticky top bar, account menu
│ ┌──────────┐ ├─────────────────────────────────────────────────────┤
│ │🏢 Société│ │ Bonjour Seif                                         │
│ │  MF …    │ │ Vendredi 4 décembre 2026, TitanCore SUARL            │
│ └──────────┘ │ ┌ Mettez en place … 1 sur 5 ┐ ┌ TVA de novembre ──┐ │
│ ⌂ Tableau    │ │ ▬▬▬▭▭▭▭▭▭▭                │ │ 24 jours          │ │
│              │ │ ✓ Créer l’espace          │ │ ●━━━━━━━━━━━│━━━  │ │
│              │ │ ② Ouvrir l’exercice  ←next │ │ Date limite : …   │ │
│              │ │ ③ … ④ … ⑤ …               │ └───────────────────┘ │
│              │ └───────────────────────────┘ ┌ Votre société ────┐ │
│              │                               └───────────────────┘ │
└──────────────┴─────────────────────────────────────────────────────┘
```

- **Sidebar** (248px, surface): brand, the current company (name + MF), navigation. Only features that exist are listed.
- **Top bar:** the account menu (avatar initials, name) holding email, role, theme and sign-out. On phones it joins the header row next to the Menu button.
- **Dashboard:** the setup checklist (left, wider) highlights the **next step** with its explanation; the TVA card shows days left, the due month as a track (today and the 28th), and the exact due date; a company facts card.
- **Sign-in / sign-up:** split screen. The form is on the left (theme switch in the header); on the right, on a subtle fill, a short promise and a real balanced entry as the product preview.

## Navigation and feedback (sixth pass)

- **Sidebar groups:** "Pilotage" (dashboard) and "Comptabilité" (plan comptable, exercices); later steps add "Fiscalité" and "Paramètres".
- **Command bar** (top bar button, or Ctrl K / ⌘ K anywhere): jump to a page, an account (by number, label, parent label or application role, so "banque" finds 5321), or run an action (open a fiscal year, change theme). Arrow keys move, Enter opens, Escape closes. Deep links: `/plan-comptable?compte=5321` opens the account's branch and highlights it; `/plan-comptable?onglet=application`; `/exercices?ouvrir=1`.
- **Toasts** (bottom right, polite live region) confirm actions with the same verb as the button ("Créer le compte" → "Compte 6061 créé."). Success toasts leave after 4.5s; errors stay until closed.
- **Chart of accounts as a tree:** two-digit accounts open by default (about 320 rows instead of 601); chevrons expand and collapse; "Tout déplier / Tout replier"; a search shows matches with their ancestors; class rows are tinted and set in the display face.

## UX rules

- **Forms:** labels above inputs; placeholders show the expected format (e.g. MF `1234567A/M/A/000`); errors under the field in red, plus a summary alert for server errors; the submit button shows a spinner and a verb in progress ("Connexion…").
- **Passwords:** a show/hide toggle, a caps-lock warning, and a strength meter on sign-up.
- **Login:** remembers the last email used in this browser and focuses the password field when the email is prefilled.
- **Menus:** open on click, close on Escape (focus returns to the trigger) and on outside click.
- **Never invent figures:** a card shows real data or a clear "to do" state.
- Keyboard first: visible focus ring everywhere; Enter submits; logical tab order. `prefers-reduced-motion` turns transitions off.

## Voice (French)

- Accounting vocabulary used precisely: _écriture_, _comptabiliser_ (post), _extourner_ (reverse), _exercice_, _période_, _clôturer_ (lock).
- A button names its outcome, and the confirmation reuses the verb: "Comptabiliser" → "Écriture comptabilisée".
- Errors say what happened and how to fix it, without apologising.

## Rules for later screens

- Tables: on a card; header text `--text-faint` at 12px; 1px row lines; amounts right-aligned with tabular figures; a totals row on a double rule.
- Primary action at the top right of the page header; one primary button per view.

## Invoice preview (invoice-preview, 2026-12-05)

- **The paper sheet** (`<InvoiceDocument>`, `.invoice-paper`): an invoice is judged as printed, so it is a white sheet in both themes, with its own fixed ink (`#1A1D23`), soft ink and rule colours rather than theme tokens. In dark mode it floats on the page with a deeper shadow. A4 width at most (794px); `compact` for side columns.
- **Hierarchy:** title in the display face (30px, tight tracking) over a 2px ink rule; seller and client side by side; lines table with a 1px ink header rule; TVA summary on the left, totals on the right, TTC (and net when there is a withholding) on a double rule; the amount in words as the closing sentence ("Arrêtée la présente facture à la somme de …").
- **"Aperçu de contrôle"** sits top right in a dashed outline: this is a check of what is booked, not an issued invoice. The tooltip says so.
- **Missing mentions** (art. 18-II) are listed in an amber box under the sheet's content, phrased as what is missing ("Le numéro de la facture").
- **El Fatoora marks:** CEV QR code (only a checked PNG), TTN reference, "Signée électroniquement".
- **Printing:** set `html.printing-invoice` before `window.print()`; only the sheet prints.
- **Narrow sheets:** the sheet is a size container (`container: invoice`); under 560px the parties and the totals stack, the totals come before the TVA summary, and the "Aperçu de contrôle" tag moves above the title.
- **Quick entry side column:** "Aperçu" with a small "Facture | Écriture" segmented switch (remembered per browser, entry by default); the compact sheet scrolls inside the card, "Agrandir la facture" opens it full size in a wide modal on `--surface-2`.
- **Invoice dialog** (`<InvoiceDialog>`): wide modal titled after the document ("Facture FA-2026-0417"), actions top right ("Télécharger le XML" for El Fatoora files, "Imprimer"), the sheet below. On import cards a small "Voir la facture" button sits under the TTC amount.
- **From an entry:** the source note ("Saisie depuis une facture." / "Facture importée depuis El Fatoora.") carries a "Voir la facture" link-button that loads the invoice into the same dialog; a reduced invoice shows its grey note under the header.
- **Compact sheet order:** in the side column the missing mentions come first (under the tag), since the sheet scrolls; TVA labels never wrap.

## Dashboard (dashboard-todo, 2026-12-05)

```
Bonjour Seif / Samedi 5 décembre 2026, Société
┌ Banque │ Caisse │ Clients │ Fournisseurs │▀À payer le 28/12▀┐   ← one strip of figures
└────────┴────────┴─────────┴──────────────┴──────────────────┘
┌ (Mise en place…, while steps are left) ┐ ┌ Prochaines échéances ┐
┌ À traiter                        4     ┐ │ Déclaration de nov.  │
│▌La déclaration de novembre est bloquée ›│ │ 23 jours ●━━━━━│━━   │
│▌1 facture El Fatoora à comptabiliser   ›│ │ 28/01 · 28/02 · …    │
└────────────────────────────────────────┘ ┌ Votre société        ┐
┌ ✓ Mise en place terminée  Revoir les étapes ┐  (once set up)
```

- **Figures strip:** one card split into cells by hairlines, like ledger columns, rather than five separate cards. Label (soft), amount in the display face at 24px with tabular figures, hint (faint) saying what the figure is and its date. Overdrawn amounts are red with a real minus sign. The tax cell ("À payer le 28/12", or "Crédit de TVA") carries the coral deadline mark (3px top rule, faint coral wash), the only coral on the page besides the deadline track. Two columns under 800px.
- **À traiter:** rows that bleed to the card edges, each a link with a 3px tone bar on the left (red: blocks the declaration, blue: ordinary work, green: ready to declare), a bold sentence with the count in it, a soft detail line and a chevron. Most pressing first. Empty state: a green check, "Rien à traiter" and the next deadline.
- **Prochaines échéances** replaces the TVA card: the nearest deadline keeps the countdown and month track; four more as a quiet two-column list; a footnote asks to check the official dates.
- **Setup checklist:** first while steps are left; once done it folds to one line under "À traiter" ("Mise en place terminée", "Revoir les étapes" expands it).

## Accounting firm (accountant-platform, 2026-12-05)

- **Portefeuille** (`/cabinet`): a page header with the firm name and one primary action ("Nouveau dossier client"); a search box with a one-line summary ("4 dossiers : 1 bloqué, 2 en cours, 1 déclaré"); one table of client files, the most pressing first. Columns: file (name, MF), declaration status, drafts, El Fatoora, bank, amount due on the 28th, collaborators, "Ouvrir". Zero counts show as a dash so the numbers that matter stand out. Under 800px only the file, its status and "Ouvrir" remain.
- **Status chips**: small pills with a dot, sharing the dashboard's tones: red "Bloqué", green "Prêt à déclarer", blue "En cours", amber "Pas d'exercice", grey "Déclaré" (the row's name goes soft too). A sentence under the chip says why or when ("1 brouillon de novembre", "Novembre, échéance dans 23 jours").
- **Active client banner**: on every page of a client file (not on the firm's own pages), a slim primary-tinted bar with a 4px primary left rule: "Dossier client", the company name, its MF, and on the right the admin's quiet links ("Inviter le gérant", "Retirer du portefeuille") and a secondary "← Portefeuille" button. It is the one strong cue that says which company you are writing in.
- **Team** (`/cabinet/equipe`): the members table and invite card reuse the company members page layout; "Accès aux dossiers" is a client × collaborator check grid that answers at once (optimistic) and confirms with a toast ("Accès mis à jour pour …").
- **Company switcher**: grouped under the firm's name, then "Autres sociétés".
- **Opening balances** (`/ouverture`): the entry form's ledger cells (bordered here, since every cell is to be filled), totals on a double rule, and the running "Écart" in red beside the save button, turning to a green "Équilibré".

## Unslop pass (2026-12-12)

Audit with the unslop skill (heydamir/unslop, CC BY 4.0, vendored in `.claude/skills/unslop`). Verdict: light slop, so polish mode: the "Clear ledger" direction, palette and fonts stay.

- Direction: bookkeeping and monthly declarations for Tunisian SMEs and their accounting firms; exact, calm, dutiful; ledger paper and the 28th of the month. Moments: the deadline card and the balanced totals. Signature: the coral mark on the 28th.
- Weights stop at 600. No 700 or 650.
- No negative letter spacing under 16px. Display titles keep theirs.
- No italic: secondary text (opening rows, unknown invoice party, empty invoice) uses `--text-faint`.
- Page titles name the screen, never greet: the dashboard is "Tableau de bord".
- Toasts are one short statement without a final period ("Brouillon enregistré"). Messages of two sentences keep their periods.
- Keyboard shortcuts in copy are keycaps (`<kbd>`), as in the entry hint.
- Row headers in tables (`tbody th`) get the same padding and rule as cells.
- Card titles inside a `card` use `.card-title` (15px, 600), the same as `card-head h2`.

## Owner space (owner-space, 2026-12-12)

The gérant's own navigation, in plain words. Same "clear ledger" tokens and type; no new colours.

- **Navigation by role.** Owners see "Mon espace": Accueil, Documents, Impôts, Mon comptable. Accountants see the full books. "Vue comptable complète" / "Vue gérant" in the account menu switches, remembered in `localStorage['compta-view']`. The e2e suites start in the accountant view (`playwright.config.ts`).
- **Vocabulary.** No débit/crédit in the owner space: "Une dépense / Une vente", "Montant total payé (TTC)", "Classée en", "Justificatif". Values read from a PDF say so under the field: « Lu sur le document : … ».
- **Documents.** Two panes: the inbox list (sticky, 240–300px) and the selected document (preview beside a 300–380px form; stacked under 1100px). El Fatoora files preview through `InvoiceDocument`. On phones a PDF is offered as "Ouvrir le fichier" instead of an empty frame. Tabs "À traiter", "Justificatifs manquants", "Classés", with counts; `?vue=manquants` opens the second.
- **Impôts: the one bold element** is "À mettre de côté": the amount in the display face (clamp 36–52px, -0.035em), over a 10px strip split into its parts. The parts use the primary blue at full, 55 % and 25 % strength, repeated as the left rule of each legend item. Coral stays for dates: the next instalment's date only.
- **Tax lines** follow the ledger rules: amounts right-aligned, the applied tax (IS or minimum) in bold, the balance on a double rule. Rates are listed with their source in a closed "Taux utilisés" section.
- **Undo.** A toast can carry one action ("Annuler"), used after discarding a document.

## Owner flow, second pass (owner-ai-assist, 2026-12-13)

- **Mon espace** replaces the dashboard at `/` in the owner view (the accountant view keeps the
  full dashboard). Four blocks, no charts: the set-aside figure (largest number on the screen,
  same type as Impôts), "À traiter" as two plain links plus a drop zone, the next two dates
  (date first, in the deadline colour), and one next action. One column under 720 px.
- **The slip card** (`.slip`): what was read, as a receipt would print it: supplier and total on
  one line, then date, number, category, VAT as a definition list. One primary action
  ("Valider"), one secondary ("Modifier"), one text link ("Garder en brouillon"). Unsure values
  get a dotted underline and "à vérifier" in the warning colour, never a red error: the owner
  checks, nothing is wrong yet.
- **Categories** are words the owner uses ("Loyer", "Repas et réceptions"), never account
  numbers; "Autre compte…" opens the account picker for the accountant's precision.
- **Automatic reading** is one quiet line above the tabs (state, who and when, one link). The
  consent dialog lists what, where, what happens to it, the log and how to stop, one fact per
  line; the confirm button repeats the action ("Activer la lecture automatique"). While a file
  is read its row says "Lecture…"; a failed reading is a toast, and the form stays.
- **Impôts in plain words**: an "En clair" paragraph and a "Que faire maintenant" list sit above
  the detailed table, in body type, with amounts in tabular figures inside the sentence.

## Months (monthly-close, 2026-12-13)

- **The list** (`/gerant/mois`): one card, one row per month, the current one first. Title in the
  display face, then the state (an icon and words, never colour alone: lock "Clôturé", check
  "Complet", alert "n points à compléter"), then the due date in the deadline colour on the right.
  A closed month shows no date.
- **The month page**: a back link, the month as the title, "À déclarer avant le" and the date in
  coral (the only coral on the page). The remote-declaration question appears once, as a card with two
  buttons, and disappears when answered. A single note line says the figures are provisional while
  documents remain to process.
- **Four slots** in a 2 × 2 grid (one column under 720 px): invoices bought, invoices sold, RS
  certificates, bank statement. Each says what is there, one state word, and has its own upload
  control (a label around a visually hidden file input, so it is a real keyboard control with a
  visible focus ring); the slot itself also takes a dropped file. States use the existing
  success and warning tokens, never danger: something missing is to do, not wrong.
- **"À compléter"** lists the gaps in plain words, each linking to where it is fixed. **"En clair"**
  holds the sentences from `explainMonth`; **"Chiffres du mois"** is the ledger table with the
  total on a double rule.

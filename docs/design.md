# Design direction: Compta-light

_Fourth pass (2026-12-04): dark, premium style with a light mode, in ClearCompany's colours (user request). Every later UI step reads this first and stays consistent with it._

## Subject, audience, job

- **Subject:** bookkeeping for Tunisian SMEs under the SCE: journals, the grand livre, the balance, the monthly TVA return.
- **Audience:** the company owner (not an accountant) and their external accountant (fast, keyboard-first, reads numbers all day).
- **Job of every screen:** read and enter numbers without mistakes, in an interface that feels like a modern fintech product.

## Direction: premium, glass, ClearCompany colours (dark and light)

Colours follow clearcompany.com, taken from a screenshot of the site the user shared: **Armadillo `#37352A`** for dark surfaces (their header and hero), **Coral `#FF7A52`** as the single accent (their buttons, icons and banner), and a **warm cream** for light sections. There is no blue.

- **Dark theme:** a deep Armadillo base (`#2B2920`), the sidebar in Armadillo itself, frosted panels in white tints, warm off-white text.
- **Light theme:** a warm cream background (`#F7F6F2`), white panels, Armadillo text. The sidebar **stays Armadillo** in light mode, like their dark header over cream sections.
- **One accent, coral, glowing only where it means something:** the primary button (dark text on coral, as on their "Book a demo"), the TVA due day, the current nav item, progress and the balanced total. If everything glows, nothing does.
- **Colour has meaning:** coral = action and key date; amber = deadline within 5 days; green = done, balanced; red = error, imbalance, negative amount. Errors also carry text and a border, because red and coral are close.
- **Accounting conventions kept:** amounts right-aligned with tabular figures; a final total sits on a **double rule** in the accent.
- **Brand moment:** sign-in and sign-up show a real, balanced sales entry (411 / 706 / 4366, 1 190,000 DT) in a glass card, closing on "Équilibrée".

## Themes: light and dark

- Three choices in a switch (sidebar, and top-right on sign-in): **Auto** (follows the OS, the default), **Clair**, **Sombre**. The choice is saved in the browser (`localStorage['compta-theme']`) and applied before first paint by an inline script in `index.html`, so there's no flash.
- All colours are CSS custom properties on `:root` (dark) and `:root[data-theme='light']`; the sidebar re-scopes the light tokens to stay dark. Components never use raw colours; tints use `color-mix()` on the tokens.
- Text glows are dropped in light mode (they look smudged on white).

## Tokens

| Token                          | Dark                  | Light                 | Use                                                      |
| ------------------------------ | --------------------- | --------------------- | -------------------------------------------------------- |
| `--bg`                         | `#2B2920`             | `#F7F6F2`             | Page background                                          |
| `--sidebar-bg`                 | `#37352A`             | `#37352A`             | Sidebar (Armadillo in both)                              |
| `--text`                       | `#F7F5EF`             | `#37352A`             | Primary text                                             |
| `--text-soft` / `--text-faint` | `#C9C5B5` / `#ADA998` | `#5E5B4F` / `#6B685B` | Secondary / tertiary text                                |
| `--accent` (fills)             | `#FF7A52`             | `#FF7A52`             | Buttons, due day, progress; text on it `#1F1D16` (6.5:1) |
| `--accent-text`                | `#FF7A52`             | `#B8431F`             | Links, accent text and icons                             |
| `--deadline`                   | `#FCD34D`             | `#A16207`             | Urgent countdown (5 days or less)                        |
| `--success`                    | `#6EE7A0`             | `#15803D`             | Done, balanced                                           |
| `--danger`                     | `#FCA5A5`             | `#B91C1C`             | Errors, imbalance                                        |
| `--glass`, `--stroke`          | white tints           | Armadillo tints       | Panels, hairlines                                        |
| Radii                          | 8 · 12 · 18           | same                  | Controls · small blocks · panels                         |

Contrast (checked): every text colour passes AA on its background in both themes. The lowest are coral text on dark panels (4.6:1) and light `--success` (4.6:1).

## Type

- **Manrope** (variable, 600–800) for display: page titles, the sign-in pitch, KPI values, panel titles, ledger amounts. Slight negative tracking on large sizes.
- **Public Sans** (400/500/600) for UI text, labels and tables.
- Every number uses `tabular-nums`. Scale (1.2 ratio, 15px base): 12.5 · 15 · 18 · 21.6 · 26 · 31 (KPI).
- Sentence case. No all-caps labels or eyebrows.

## Layout

```
Sign-in                                          App
┌──────────────────────────────────────────┐    ┌──────────┬──────────────────────────────────┐
│ ▣ Compta-light                           │    │ ▣ Compta │ Tableau de bord                  │
│ Pitch (Manrope, large)   ┌────────────┐  │    │┌────────┐│ Bonjour Seif                     │
│                          │ Connexion  │  │    ││Société ││ ┌────────┐┌────────┐┌────────┐   │
│ ┌ glass ledger ───────┐  │ [email]    │  │    ││MF …    ││ │TVA 24 j││ 1/5 ▬▬ ││À ouvrir│   │
│ │411  1 190           │  │ [password] │  │    │└────────┘│ └────────┘└────────┘└────────┘   │
│ │706        1 000     │  │ [Se conn.] │  │    │ ⌂ Tableau│ ┌ Déclaration ─────┐┌ Mise en ─┐ │
│ │4366         190     │  └────────────┘  │    │          │ │ l m m j v s d    ││ ✓ 1 …    │ │
│ │═════ ═════ (glow)   │                  │    │          │ │ … [28 glow] …    ││ 2 …      │ │
│ └─────────────────────┘                  │    │ user  ⏻  │ └──────────────────┘└──────────┘ │
└──────────────────────────────────────────┘    └──────────┴──────────────────────────────────┘
```

- Sidebar 240px, sticky glass. Company block at the top, user + logout at the bottom. Navigation lists only features that exist.
- Dashboard: KPI row (3 tiles, **real data only**; the TVA tile is the accent tile) → deadline calendar (3fr) + setup list (2fr).
- Content max 1240px, left-aligned. Forms max 28rem.
- Below 1000px the two dashboard panels stack; below 900px sign-in stacks with the form first; below 800px the sidebar becomes a sticky top bar with a menu button and KPI tiles stack.

## Interaction

- Keyboard first: 2px accent focus ring; inputs get a soft accent halo on focus (red when invalid).
- Motion only in response to an action (button press, hover, focus). No entrance animations; `prefers-reduced-motion` turns transitions off.
- Errors say what happened and how to fix it, in French, without apologising. Empty states say what to do next.

## Voice (French)

- Accounting vocabulary used precisely: _écriture_, _comptabiliser_ (post), _extourner_ (reverse), _exercice_, _période_, _clôturer_ (lock).
- A button names its outcome, and the confirmation reuses the verb: "Comptabiliser" → "Écriture comptabilisée".

## Rules for later screens

- Tables: glass panel; rows separated by `--stroke` hairlines; header text `--text-faint`; amounts in Manrope 600, right-aligned; totals row on an accent double rule.
- Never invent figures for KPIs: show a real value or a clear "to do" state.

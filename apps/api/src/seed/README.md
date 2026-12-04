# Seed data

## `sce-chart.draft.csv` (draft, not yet loaded)

The chart of accounts from the **NC 01 nomenclature** (Norme comptable générale, Système comptable des entreprises, loi 96-112 and décret 96-2459): 601 accounts, classes 1 to 7.

Columns: `Compte`, `Libellé`, `Classe`, `Niveau` (number of digits), `Compte parent`, `Imputable` (`Oui` = leaf account that can take entry lines), `Rôle dans l’application` (system account role, see plan step 10) and `Note`.

**Status: waiting for accountant review** (plan open question 2). The review happens in the shared sheet "Plan comptable tunisien (NC 01) – brouillon à valider". Two proposed roles have no dedicated NC 01 account and must be confirmed: timbre fiscal collected (`437`) and rounding differences (`657`). The TVA collectée account (`436711` sur les débits vs `436712` sur les encaissements) also depends on the company's regime.

Once validated, step 10 renames this file to `sce-chart.csv` and seeds it for every new company.

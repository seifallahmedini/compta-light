# TEIF fixtures

Written by hand from TTN's official schema `facture_INVOIC_V1.8.8_withoutSig.xsd` and the
code lists of the Guide d'implémentation TEIF V2.0 (see `docs/research/2026-12-05-rs-rates-and-teif.md`).
They are **not** real El Fatoora files. Add anonymised real invoices here when available and
give each an expected-result test; they take precedence over these if they disagree.

- `v188-simple.xml`: the i20 repair invoice (19 % + 0 % débours + timbre), signed by TTN
  (signature block stubbed, `RefTtnVal` present).
- `v188-multirate.xml`: 19 %, 13 % and 7 %, FODEC (I-1603) and timbre.
- `v187-comma.xml`: schema version 1.8.7, amounts with a decimal comma (allowed before 1.8.8).

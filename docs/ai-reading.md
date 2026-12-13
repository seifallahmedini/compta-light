# AI reading of receipts and invoices

Compta-light can read a photo or a PDF of a receipt with Claude and fill the confirm card
(supplier, date, number, amounts, VAT rate). This page covers how it works, how to turn it on,
and how to measure it on real documents.

## How it works

1. The owner uploads a document in **Mon espace › Documents**.
2. If the PDF has a text layer, the app reads it in code first (`documents/suggest.ts`). Those
   values are exact and always win.
3. If automatic reading is on for the company, the API sends the file to Claude
   (`POST /documents/:id/read`, `modules/documents/read.ts`). The model returns structured
   values with a confidence and the text it read each one from (`AiReadingSchema`).
4. Code checks the reading (`checkReading`): amounts parsed to millimes, HT + TVA + timbre = TTC,
   known rates, plausible date, well-formed matricule fiscal. A failed check lowers the
   confidence, nothing is corrected. If checks fail, the fallback model reads once more.
5. The owner sees the card with "à vérifier" next to unsure values, and confirms. Nothing is
   posted without that tap.

The model never computes: totals, VAT and the entry are done in code from the values read.

## Turning it on

- Server: set `ANTHROPIC_API_KEY`. Optional: `AI_MODEL` (default `claude-haiku-5-5`),
  `AI_FALLBACK_MODEL` (default `claude-sonnet-5-5`), `AI_TIMEOUT_MS` (default 20000).
  Without a key, the setting is hidden and the app works as before.
- Or Azure AI Foundry: set `AI_PROVIDER=azure-openai`, `AZURE_OPENAI_ENDPOINT`
  (`https://<resource>.services.ai.azure.com/openai/v1`; the `/responses` URL is accepted too),
  `AZURE_OPENAI_API_KEY` and `AI_MODEL` = the deployment name (a model that reads images and
  PDFs and supports structured outputs). The same instructions and checks apply; the consent
  dialog then names Microsoft Azure instead of Anthropic.
- Company: the owner turns on **Lecture automatique** above the documents tabs and accepts the
  consent dialog. Off by default. Enabling, disabling and every reading are in the history.
- Rate limit: 60 readings per 10 minutes per company.

## Data and consent

- Only the file is sent, base64, in a single Messages API call: no Files API, no tools, no
  other company data.
- Anthropic processes it in the United States. Under the commercial terms, API inputs are not
  used for training and are not kept beyond Anthropic's standard retention.
- The consent dialog says this in plain French. The owner can turn it off at any time.
- Tunisian personal-data law (loi organique 2004-63) applies when receipts name people. Check
  with the company's counsel before turning it on for clients; keep the consent record.

## Retenue à la source certificates and bank statements

The same consent, provider and logging cover **retenue à la source (RS) certificates** that a
customer gives when it withholds part of a payment. `POST /documents/:id/read` on a document of
kind `rs_certificate` calls `readCertificate` on the same reader (Claude or Azure) with a fixed
French prompt: the document is data, amounts are copied as printed, the payer is the company that
withheld. The answer is `RsCertificateReadingSchema` (payer name and matricule, date, reference,
base, rate, amount; each with a confidence and the text it came from).

Code, not the model, checks it (`checkCertificate`): amount = base × rate to one millime, a
well-formed payer matricule, a plausible date, a rate that exists in the RS table. A failed check
gets one more reading with the larger model; the result is marked, never corrected. The reading
is stored in `suggestions.certificate`; the owner confirms it (step 7), and only then does a
certificate exist. The month of the document is never changed by a reading.

**Bank statements are never read**, by any provider, even when the company has consented: they
are stored for their month and `POST /documents/:id/read` refuses them. The consent dialog says
so.

## Measuring accuracy (`ai:eval`)

The evaluation script runs the reader on a folder of real receipts and compares with what a
person wrote down. Real receipts never go in the repository: the script refuses a folder inside
it.

1. Make a folder outside the repo, for example `~/recus-eval`, with the files and an
   `expected.csv`:

   ```csv
   file,partner,date,reference,total,rate
   cafe.jpg,Café des Arts,2026-12-04,004512,"12,500",19
   taxi.jpg,Taxi Ben Ali,2026-11-20,,8.000,0
   ```

   Leave a cell empty when the value is not printed; it is then not scored.

2. Run it with your key:

   ```sh
   cd apps/api
   ANTHROPIC_API_KEY=sk-... pnpm ai:eval --dir ~/recus-eval \
     --models claude-haiku-5-5,claude-sonnet-5-5 --price-in 1 --price-out 5
   ```

   `--price-in` and `--price-out` are the current prices in dollars per million tokens (check
   the Anthropic pricing page); without them the script prints tokens only.

3. It prints, per model: accuracy for partner, date, reference, total and rate; tokens used and
   the estimated cost; and every mismatch. Nothing is stored.

Aim for at least 30 receipts across thermal tickets, Arabic-only receipts, handwritten notes and
TEIF/PDF invoices before choosing the default model.

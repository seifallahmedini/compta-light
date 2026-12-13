/**
 * Evaluates AI reading on a folder of real receipts, kept OUTSIDE the repository.
 *
 *   pnpm --filter @compta/api ai:eval -- --dir ~/recus-eval --models claude-haiku-5-5,claude-sonnet-5-5
 *
 * The folder holds the receipts (PDF, JPEG, PNG) and expected.csv with the columns
 * file, partner, date, reference, total, rate. Needs ANTHROPIC_API_KEY, or AI_PROVIDER=azure-openai
 * with AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_API_KEY (models are then deployment names).
 * See docs/ai-reading.md.
 * Prints accuracy per field and model, tokens used (and cost, with --price-in/--price-out in
 * dollars per million tokens), and every mismatch. Nothing is written anywhere.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { AiReading } from '@compta/domain';
import { createAnthropicReader } from '../src/ai/anthropic.js';
import { createAzureOpenAiReader } from '../src/ai/azureOpenAi.js';
import { assertOutsideRepo, EVAL_FIELDS, parseExpectedCsv, scoreReadings } from '../src/ai/eval.js';
import type { ReadableMime } from '../src/ai/reader.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const MIME: Record<string, ReadableMime> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

async function main() {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string' },
      models: { type: 'string', default: process.env.AI_MODEL ?? 'claude-haiku-5-5' },
      'price-in': { type: 'string' },
      'price-out': { type: 'string' },
      'timeout-ms': { type: 'string', default: '60000' },
    },
  });
  const dir = path.resolve(values.dir?.replace(/^~(?=\/|$)/, process.env.HOME ?? '~') ?? '');
  assertOutsideRepo(values.dir ? dir : '', REPO_ROOT);
  const azure = process.env.AI_PROVIDER === 'azure-openai';
  const apiKey = azure ? process.env.AZURE_OPENAI_API_KEY : process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(`${azure ? 'AZURE_OPENAI_API_KEY' : 'ANTHROPIC_API_KEY'} manquant.`);
  }
  if (azure && !process.env.AZURE_OPENAI_ENDPOINT)
    throw new Error('AZURE_OPENAI_ENDPOINT manquant.');

  const rows = parseExpectedCsv(await readFile(path.join(dir, 'expected.csv'), 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  const models = values.models
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);

  // Token counts come from the API's answers, through a fetch that reads the usage block.
  const usage = { input: 0, output: 0 };
  const countingFetch: typeof fetch = async (input, init) => {
    const res = await fetch(input, init);
    try {
      const body = (await res.clone().json()) as {
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      usage.input += body.usage?.input_tokens ?? 0;
      usage.output += body.usage?.output_tokens ?? 0;
    } catch {
      // not JSON (error page): nothing to count
    }
    return res;
  };
  const options = { apiKey, timeoutMs: Number(values['timeout-ms']), fetch: countingFetch };
  const reader = azure
    ? createAzureOpenAiReader({ ...options, endpoint: process.env.AZURE_OPENAI_ENDPOINT! })
    : createAnthropicReader(options);

  for (const model of models) {
    usage.input = 0;
    usage.output = 0;
    const readings: Record<string, AiReading | undefined> = {};
    for (const row of rows) {
      const mime = MIME[path.extname(row.file).toLowerCase()];
      if (!mime) {
        console.warn(`${row.file} : format non pris en charge, ignoré`);
        continue;
      }
      try {
        const bytes = await readFile(path.join(dir, row.file));
        readings[row.file] = await reader.read({ bytes, mime, model });
      } catch (err) {
        console.warn(`${row.file} : lecture impossible (${(err as Error).message})`);
      }
    }
    const score = scoreReadings(model, rows, readings, today);

    console.log(`\n== ${model} — ${score.files} justificatifs, ${score.failed.length} non lus`);
    for (const f of EVAL_FIELDS) {
      const { correct, scored } = score.fields[f];
      const pct = scored === 0 ? '—' : `${Math.round((correct / scored) * 100)} %`;
      console.log(
        `  ${f.padEnd(10)} ${String(correct).padStart(3)}/${String(scored).padEnd(3)} ${pct}`,
      );
    }
    console.log(`  jetons : ${usage.input} en entrée, ${usage.output} en sortie`);
    if (values['price-in'] && values['price-out']) {
      const cost =
        (usage.input * Number(values['price-in']) + usage.output * Number(values['price-out'])) /
        1e6;
      const per = score.files ? cost / score.files : 0;
      console.log(`  coût estimé : $${cost.toFixed(4)} (≈ $${per.toFixed(5)} par justificatif)`);
    }
    if (score.mismatches.length > 0) {
      console.log('  écarts :');
      for (const m of score.mismatches) {
        console.log(`    ${m.file} · ${m.field} : attendu « ${m.expected} », lu « ${m.got} »`);
      }
    }
  }
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});

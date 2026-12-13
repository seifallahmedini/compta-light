import path from 'node:path';
import { checkReading, parsePrintedAmount, type AiReading } from '@compta/domain';

/**
 * Scoring for the AI reading evaluation (scripts/ai-eval.ts). Pure functions: the script does
 * the file reading and the model calls; these compare readings with what a person wrote down.
 */

export const EVAL_FIELDS = ['partner', 'date', 'reference', 'total', 'rate'] as const;
export type EvalField = (typeof EVAL_FIELDS)[number];

export interface ExpectedRow {
  file: string;
  partner: string;
  date: string;
  reference: string;
  /** TTC as printed or written ("12,500" or "12.500"). */
  total: string;
  /** Main TVA rate in percent ("19", "0"). */
  rate: string;
}

export interface Mismatch {
  file: string;
  field: EvalField;
  expected: string;
  got: string;
}

export interface ModelScore {
  model: string;
  files: number;
  /** Files the reader could not read (error or timeout). */
  failed: string[];
  fields: Record<EvalField, { correct: number; scored: number }>;
  mismatches: Mismatch[];
}

/** Splits one CSV line, with double quotes around values that hold commas. */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((v) => v.trim());
}

/** Reads expected.csv: columns file, partner, date, reference, total, rate (any order). */
export function parseExpectedCsv(csv: string): ExpectedRow[] {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim() !== '');
  const header = splitCsvLine(lines[0] ?? '').map((h) => h.toLowerCase());
  const columns = ['file', ...EVAL_FIELDS] as const;
  const missing = columns.filter((c) => !header.includes(c));
  if (missing.length > 0)
    throw new Error(`expected.csv: colonnes manquantes : ${missing.join(', ')}`);
  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line);
    const get = (c: string) => cells[header.indexOf(c)] ?? '';
    return {
      file: get('file'),
      partner: get('partner'),
      date: get('date'),
      reference: get('reference'),
      total: get('total'),
      rate: get('rate'),
    };
  });
}

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9؀-ۿ]+/g, ' ')
    .trim();

function sameValue(field: EvalField, expected: string, got: string): boolean {
  switch (field) {
    case 'partner':
      return plain(expected) === plain(got);
    case 'reference':
      return expected.replace(/\s/g, '').toLowerCase() === got.replace(/\s/g, '').toLowerCase();
    case 'total': {
      const a = parsePrintedAmount(expected);
      const b = parsePrintedAmount(got);
      return a !== null && b !== null && a.equals(b);
    }
    case 'rate':
      return got === `TVA${expected.replace(/\s|%/g, '')}`;
    default:
      return expected === got;
  }
}

/**
 * Compares one model's readings with the expected rows, after the same checks the app runs.
 * A file with no reading (the reader failed) counts as wrong on every field it should have.
 * An empty expected value is not scored (nothing printed to read).
 */
export function scoreReadings(
  model: string,
  rows: ExpectedRow[],
  readings: Record<string, AiReading | undefined>,
  today: string,
): ModelScore {
  const fields = Object.fromEntries(
    EVAL_FIELDS.map((f) => [f, { correct: 0, scored: 0 }]),
  ) as ModelScore['fields'];
  const mismatches: Mismatch[] = [];
  const failed: string[] = [];
  for (const row of rows) {
    const reading = readings[row.file];
    if (!reading) failed.push(row.file);
    const s = reading ? checkReading(reading, today).suggestions : undefined;
    const got: Record<EvalField, string> = {
      partner: s?.partnerName?.value ?? '',
      date: s?.date?.value ?? '',
      reference: s?.reference?.value ?? '',
      total: s?.totalTtc?.value ?? '',
      rate: s?.taxCode?.value ?? '',
    };
    for (const field of EVAL_FIELDS) {
      const expected = row[field];
      if (expected === '') continue;
      fields[field].scored++;
      if (sameValue(field, expected, got[field])) fields[field].correct++;
      else mismatches.push({ file: row.file, field, expected, got: got[field] });
    }
  }
  return { model, files: rows.length, failed, fields, mismatches };
}

/**
 * Real receipts must stay out of the repository (they hold real names and amounts). The script
 * refuses a folder inside it, or no folder at all.
 */
export function assertOutsideRepo(folder: string, repoRoot: string): void {
  if (!folder) throw new Error('Indiquez le dossier des justificatifs (hors du dépôt).');
  const rel = path.relative(path.resolve(repoRoot), path.resolve(folder));
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    throw new Error('Le dossier des justificatifs doit être hors du dépôt.');
  }
}

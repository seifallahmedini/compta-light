import { Money } from './money.js';

/** "1234.5" → "1234,500" (no thousands separator, so Excel FR reads it as a number). */
export function csvAmount(value: string | null): string {
  if (value === null || value === '') return '';
  return Money.fromString(value).toString().replace('.', ',');
}

const cell = (v: string) => (/[;"\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

/** CSV for Excel in French locales: ";" separator, CRLF, UTF-8 with a BOM. */
export function toCsv(headers: string[], rows: string[][]): string {
  return '﻿' + [headers, ...rows].map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
}

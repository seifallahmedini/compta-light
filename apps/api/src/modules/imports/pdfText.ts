import type { TextItem } from '@compta/domain';
import { AppError } from '../../errors.js';

const MAX_PAGES = 60;

/**
 * Positioned text of a PDF, read with pdf.js. No script, font or network access: the
 * document is only parsed, never rendered.
 */
export async function pdfTextItems(content: Buffer): Promise<TextItem[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  let doc;
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(content),
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      stopAtErrors: true,
      verbosity: 0,
    }).promise;
  } catch {
    throw new AppError(422, 'PDF_UNREADABLE', 'Ce fichier PDF ne peut pas être lu');
  }
  try {
    if (doc.numPages > MAX_PAGES) {
      throw new AppError(422, 'PDF_TOO_LONG', `Relevé trop long (${MAX_PAGES} pages au plus)`);
    }
    const items: TextItem[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const { items: raw } = await page.getTextContent();
      for (const i of raw) {
        if (!('str' in i) || !i.str.trim()) continue;
        items.push({
          str: i.str,
          x: i.transform[4] as number,
          y: i.transform[5] as number,
          width: i.width,
          page: p,
        });
      }
    }
    return items;
  } finally {
    await doc.destroy();
  }
}

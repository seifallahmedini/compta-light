/**
 * Creates a demo company with a month of activity, through the same API the app uses:
 *   pnpm --filter @compta/api seed:demo
 * Reads apps/api/.env (DATABASE_URL). Runs once: if the demo owner exists, it prints the
 * accounts and stops. Everything in it is fictitious.
 *
 * November 2026 (the month declared in December): opening bank balance, two sales (19 % and
 * 7 %), lawyer fees with 3 % withholding, the garage's El Fatoora invoice, the BIAT statement
 * with its three operations matched, one draft left to finish, and an accountant member.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createPool } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { biatPdf } from './biat-pdf.js';

const OWNER = { email: 'demo@compta-light.tn', password: 'demo-compta-light' };
const ACCOUNTANT = { email: 'comptable@compta-light.tn', password: 'demo-comptable' };

const config = loadConfig();
await runMigrations(config.DATABASE_URL);
const pool = createPool(config.DATABASE_URL);
const app = await buildApp({ config: { ...config, LOG_LEVEL: 'warn' }, pool });
await app.ready();

const done = () =>
  console.log(
    `\nComptes de démonstration (${config.WEB_ORIGIN}) :\n` +
      `  Gérant         ${OWNER.email}  /  ${OWNER.password}\n` +
      `  Expert-comptable  ${ACCOUNTANT.email}  /  ${ACCOUNTANT.password}\n` +
      `Ouvrez « Déclaration du mois » sur novembre 2026, « Banque » et « Historique ».\n`,
  );

let cookie = '';
async function call<T = unknown>(method: string, url: string, payload?: object): Promise<T> {
  const res = await app.inject({
    method: method as 'GET',
    url,
    headers: cookie ? { cookie } : {},
    payload,
  });
  if (res.statusCode >= 400) throw new Error(`${method} ${url} → ${res.statusCode} ${res.body}`);
  const sid = res.cookies.find((c) => c.name === 'sid');
  if (sid) cookie = `sid=${sid.value}`;
  return (res.body ? res.json() : undefined) as T;
}
async function upload<T>(url: string, name: string, type: string, content: Buffer): Promise<T> {
  const boundary = '----demo' + Math.random().toString(16).slice(2);
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`,
    ),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const res = await app.inject({
    method: 'POST',
    url,
    headers: { cookie, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload,
  });
  if (res.statusCode >= 400) throw new Error(`POST ${url} → ${res.statusCode} ${res.body}`);
  return res.json() as T;
}

try {
  const exists = await app.inject({ method: 'POST', url: '/auth/login', payload: OWNER });
  if (exists.statusCode === 200) {
    console.log('La société de démonstration existe déjà.');
    done();
  } else {
    // The owner and the company (the garage's invoice is addressed to this matricule fiscal).
    await call('POST', '/auth/signup', {
      companyName: 'Société Exemple SARL',
      matriculeFiscal: '7654321C/A/M/000',
      fullName: 'Seif Allah (démo)',
      ...OWNER,
    });
    await call('POST', '/fiscal-years', { year: 2026 });
    const accounts = await call<{ id: string; code: string }[]>('GET', '/accounts');
    const journals = await call<{ id: string; code: string }[]>('GET', '/journals');
    const account = (code: string) => accounts.find((a) => a.code === code)!.id;
    const od = journals.find((j) => j.code === 'OD')!.id;
    const post = (id: string) => call('POST', `/entries/${id}/post`);

    const opening = await call<{ id: string }>('POST', '/entries', {
      journalId: od,
      date: '2026-11-01',
      label: 'Reprise du solde bancaire au 1er novembre',
      lines: [
        { accountId: account('5321'), debit: '100000', credit: null },
        { accountId: account('10131'), debit: null, credit: '100000' },
      ],
    });
    await post(opening.id);

    const partner = (kind: string, name: string, matriculeFiscal: string) =>
      call<{ id: string }>('POST', '/partners', { kind, name, matriculeFiscal });
    const darElKitab = await partner('client', 'Société Dar El Kitab', '4567891D/A/M/000');
    const benSalah = await partner('client', 'Atelier Ben Salah', '2345678B/A/M/000');
    const amri = await partner('supplier', 'Cabinet Amri', '3456789C/A/P/000');

    const quick = async (body: object, posted = true) => {
      const e = await call<{ id: string }>('POST', '/entries/quick', body);
      if (posted) await post(e.id);
      return e;
    };
    await quick({
      kind: 'sale',
      date: '2026-11-08',
      reference: 'F-2026-101',
      partnerId: darElKitab.id,
      lines: [{ accountId: account('705'), ht: '4000', taxCode: 'TVA19' }],
      stamp: '1',
    });
    await quick({
      kind: 'sale',
      date: '2026-11-20',
      reference: 'F-2026-102',
      partnerId: benSalah.id,
      lines: [{ accountId: account('705'), ht: '1500', taxCode: 'TVA7' }],
      stamp: '1',
    });
    await quick({
      kind: 'purchase',
      date: '2026-11-25',
      reference: 'H-2026-11',
      partnerId: amri.id,
      lines: [{ accountId: account('622'), ht: '800', taxCode: 'TVA19' }],
      rsCode: 'RS_HON_3',
    });
    // Left as a draft, to show what still needs doing before closing the month.
    await quick(
      {
        kind: 'sale',
        date: '2026-11-28',
        reference: 'F-2026-103',
        partnerId: benSalah.id,
        lines: [{ accountId: account('706'), ht: '350', taxCode: 'TVA19' }],
        stamp: '1',
      },
      false,
    );

    // The garage's El Fatoora invoice, re-dated to November.
    const xml = readFileSync(
      fileURLToPath(
        new URL('../../../e2e/fixtures/month-end/facture-garage-2027-01.xml', import.meta.url),
      ),
      'utf8',
    )
      .replace('>150127<', '>151126<')
      .replace('>140227<', '>141226<')
      .replace('>1501271032<', '>1511261032<');
    const teif = await upload<{ importId: string }>(
      '/imports/teif',
      'facture-garage-2026-11.xml',
      'text/xml',
      Buffer.from(xml),
    );
    await call('POST', `/imports/${teif.importId}/confirm`, {
      accountId: account('615'),
      post: true,
    });

    // The BIAT statement for November, then its three operations matched.
    const pdf = await biatPdf({
      from: '01/11/2026',
      to: '30/11/2026',
      openingDate: '31/10/2026',
      holder: 'SOCIETE EXEMPLE SARL',
      opening: '100 000,000',
      closing: '31 787,200',
      lines: [
        {
          date: '12/11/2026',
          label: 'VIR RECU DAR EL KITAB',
          ref: 'VR26112000000101',
          value: '12/11/2026',
          credit: '4 761,000',
        },
        {
          date: '18/11/2026',
          label: 'VIR EMIS GARAGE AUTO LAC',
          ref: 'VE26118000000102',
          value: '18/11/2026',
          debit: '72 950,000',
        },
        {
          date: '30/11/2026',
          label: 'COMMISSION TENUE DE COMPTE',
          ref: 'CM26130000000103',
          value: '30/11/2026',
          debit: '23,800',
        },
      ],
    });
    const statement = await upload<{ importId: string }>(
      '/imports/bank',
      'releve-biat-2026-11.pdf',
      'application/pdf',
      pdf,
    );
    const bank = await call<{ bankAccountId: string }>(
      'POST',
      `/imports/${statement.importId}/confirm-bank`,
      { accountId: account('5321') },
    );
    const lines = await call<{ id: string; label: string }[]>(
      'GET',
      `/bank-accounts/${bank.bankAccountId}/lines`,
    );
    for (const label of ['DAR EL KITAB', 'GARAGE AUTO LAC']) {
      const line = lines.find((l) => l.label.includes(label))!;
      const s = await call<{ suggestions: { item: { lineId: string } }[] }>(
        'GET',
        `/bank-lines/${line.id}/suggestions`,
      );
      await call('POST', `/bank-lines/${line.id}/match`, {
        itemLineIds: [s.suggestions[0]!.item.lineId],
      });
    }
    const fees = lines.find((l) => l.label.includes('COMMISSION'))!;
    await call('POST', `/bank-lines/${fees.id}/assign`, {
      accountId: account('6278'),
      vatCode: 'TVA19',
    });

    // The accountant joins through an invitation, like a real one would.
    const inv = await call<{ link: string }>('POST', '/invitations', {
      email: ACCOUNTANT.email,
      role: 'accountant',
    });
    const token = inv.link.split('/invitation/')[1]!;
    cookie = '';
    await call('POST', `/invitations/${token}/accept`, {
      fullName: 'Leïla Ben Amor (démo)',
      password: ACCOUNTANT.password,
    });

    console.log('Société de démonstration créée.');
    done();
  }
} finally {
  await app.close();
  await pool.end();
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type DragEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import type { DocumentView, GapCode, MonthDetail } from '@compta/domain';
import { ApiError } from '../../api/client';
import { Icon } from '../../components/Icon';
import { Loading } from '../../components/Loading';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { formatAmount } from '../../lib/format';
import { CertificateSheet } from './CertificateSheet';
import { DeleteDocumentButton } from './DeleteDocument';
import { CloseMonthDialog } from './CloseMonthDialog';
import { explainMonth } from './explainMonth';
import { longDate } from './explainForecast';
import { monthTitle } from './monthLabels';
import {
  aiSettingsQueryKey,
  documentsQueryKey,
  fetchAiSettings,
  fetchMonth,
  monthsQueryKey,
  readDocument,
  saveRemoteDeclaration,
  uploadDocument,
  uploadProof,
} from './queries';

const t = fr.owner.month.page;
const dt = (v: string) => `${formatAmount(v)} DT`;
const ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';
const ACCEPT_INVOICES = `${ACCEPT},.xml,text/xml`;
/** The files the AI reader takes (an El Fatoora XML is read by the server itself). */
const READABLE = new Set(['application/pdf', 'image/jpeg', 'image/png']);

type SlotKey = 'purchases' | 'sales' | 'certificates' | 'statement';

interface UploadOptions {
  /** Read each certificate, invoice or receipt once uploaded (automatic reading is on). */
  read?: boolean;
  /** Called with the certificate to check, when one file was sent. */
  onCertificate?: (doc: DocumentView) => void;
}

/** Sends files to a slot; the month is refreshed afterwards. */
function useSlotUpload(month: string, slot: SlotKey, opts: UploadOptions = {}) {
  const toast = useToast();
  const client = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const upload = async (files: FileList | File[]) => {
    let done = 0;
    const certificates: DocumentView[] = [];
    for (const file of Array.from(files)) {
      setBusy(file.name);
      try {
        if (slot === 'certificates') {
          const doc = await uploadProof(file, 'rs_certificate', month);
          certificates.push(doc);
          if (opts.read) {
            try {
              await readDocument(doc.id);
            } catch {
              toast(fr.owner.documents.readFailed, 'error');
            }
          }
        } else if (slot === 'statement') await uploadProof(file, 'bank_statement', month);
        else {
          const doc = await uploadDocument(file);
          // A purchase or sale PDF or photo is read like on the Documents page.
          if (opts.read && doc.kind === 'receipt' && READABLE.has(doc.mime)) {
            try {
              const { reading } = await readDocument(doc.id);
              if (reading.outcome === 'error' || reading.outcome === 'timeout') {
                toast(fr.owner.documents.readFailed, 'error');
              }
            } catch {
              toast(fr.owner.documents.readFailed, 'error');
            }
          }
        }
        done++;
      } catch (e) {
        toast(e instanceof ApiError ? `${file.name} : ${e.message}` : fr.errors.generic, 'error');
      }
    }
    setBusy(null);
    await client.invalidateQueries({ queryKey: ['owner'] });
    await client.invalidateQueries({ queryKey: documentsQueryKey });
    if (done) toast(t.uploaded(done));
    if (certificates.length === 1) opts.onCertificate?.(certificates[0]!);
  };
  return { upload, busy };
}

function Slot({
  id,
  title,
  state,
  hint,
  month,
  slot,
  uploadLabel,
  accept,
  disabled,
  options,
  children,
}: {
  id: SlotKey;
  title: string;
  state: 'ok' | 'todo' | 'missing';
  hint?: string;
  month: string;
  slot: SlotKey;
  uploadLabel: string;
  accept: string;
  disabled: boolean;
  options?: UploadOptions;
  children: ReactNode;
}) {
  const { upload, busy } = useSlotUpload(month, slot, options);
  const [dragging, setDragging] = useState(false);
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!disabled && e.dataTransfer.files.length) void upload(e.dataTransfer.files);
  };
  return (
    <section
      className="slot card"
      aria-labelledby={`slot-${id}`}
      data-state={state}
      data-dragging={dragging || undefined}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <header className="slot-head">
        <h2 id={`slot-${id}`} className="slot-title">
          {title}
        </h2>
        <span className="slot-state" data-state={state}>
          <Icon name={state === 'ok' ? 'check' : 'alert'} size={14} />
          {t.state[state]}
        </span>
      </header>
      {hint && <p className="slot-hint">{hint}</p>}
      <div className="slot-body">{children}</div>
      {!disabled && (
        <label className="slot-upload button-secondary">
          <input
            type="file"
            accept={accept}
            multiple
            className="visually-hidden"
            aria-label={uploadLabel}
            onChange={(e) => {
              if (e.target.files?.length) void upload(e.target.files);
              e.target.value = '';
            }}
          />
          <Icon name="upload" size={16} />
          <span>{busy ? t.uploading(busy) : uploadLabel}</span>
        </label>
      )}
    </section>
  );
}

/** Refreshes the month and the documents after a deletion. */
function useMonthRefresh() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: ['owner'] });
    void client.invalidateQueries({ queryKey: documentsQueryKey });
  };
}

function StatementFiles({ d }: { d: MonthDetail }) {
  const refresh = useMonthRefresh();
  if (d.statements.length === 0) return null;
  return (
    <ul className="slot-files">
      {d.statements.map((doc) => (
        <li key={doc.id}>
          <Icon name="paperclip" size={14} />
          <span>{doc.originalName}</span>
          {!d.closed && (
            <DeleteDocumentButton doc={doc} onDeleted={refresh} short className="link-button" />
          )}
        </li>
      ))}
    </ul>
  );
}

function CertificateFiles({
  d,
  onCheck,
}: {
  d: MonthDetail;
  onCheck: (doc: DocumentView) => void;
}) {
  const refresh = useMonthRefresh();
  if (d.certificates.length === 0) return null;
  const saved = new Set(d.rs.certificates.map((c) => c.documentId));
  return (
    <ul className="slot-files">
      {d.certificates.map((doc) => (
        <li key={doc.id}>
          <Icon name="paperclip" size={14} />
          <span>{doc.originalName}</span>
          {saved.has(doc.id) ? (
            <span className="slot-saved">
              <Icon name="check" size={14} />
              {fr.owner.month.cert.saved}
            </span>
          ) : (
            !d.closed && (
              <button type="button" className="link-button" onClick={() => onCheck(doc)}>
                {fr.owner.month.cert.verify}
              </button>
            )
          )}
          {!d.closed && (
            <DeleteDocumentButton doc={doc} onDeleted={refresh} short className="link-button" />
          )}
        </li>
      ))}
    </ul>
  );
}

function Slots({
  d,
  autoRead,
  onCheck,
}: {
  d: MonthDetail;
  autoRead: boolean;
  onCheck: (doc: DocumentView) => void;
}) {
  const s = d.checklist.slots;
  const c = t.slots;
  const lines = d.rs.lines;
  const certified = lines.filter((l) => l.status === 'certified').length;
  const inboxPurchases = d.checklist.blockers.inbox; // all unprocessed documents of the month
  return (
    <div className="slots">
      <Slot
        id="purchases"
        title={c.purchases.title}
        state={s.purchases.state}
        month={d.month}
        slot="purchases"
        uploadLabel={c.purchases.upload}
        accept={ACCEPT_INVOICES}
        disabled={d.closed}
        options={{ read: autoRead }}
      >
        <p>{c.purchases.count(s.purchases.count)}</p>
        {inboxPurchases > 0 && (
          <p>
            <Link to="/gerant/documents">{c.purchases.toProcess(inboxPurchases)}</Link>
          </p>
        )}
        {d.purchasesWithoutDocument.length > 0 && (
          <p>
            <Link to="/gerant/documents?vue=manquants">
              {c.purchases.withoutProof(d.purchasesWithoutDocument.length)}
            </Link>
          </p>
        )}
      </Slot>
      <Slot
        id="sales"
        title={c.sales.title}
        state={s.sales.state}
        month={d.month}
        slot="sales"
        uploadLabel={c.sales.upload}
        accept={ACCEPT_INVOICES}
        disabled={d.closed}
        options={{ read: autoRead }}
      >
        <p>{c.sales.count(s.sales.count)}</p>
      </Slot>
      <Slot
        id="certificates"
        title={c.certificates.title}
        hint={c.certificates.hint}
        state={s.certificates.state}
        month={d.month}
        slot="certificates"
        uploadLabel={c.certificates.upload}
        accept={ACCEPT}
        disabled={d.closed}
        options={{ read: autoRead, onCertificate: onCheck }}
      >
        <p>
          {lines.length === 0
            ? c.certificates.none
            : c.certificates.summary(certified, lines.length)}
        </p>
        <CertificateFiles d={d} onCheck={onCheck} />
      </Slot>
      <Slot
        id="statement"
        title={c.statement.title}
        hint={c.statement.hint}
        state={s.statement.state}
        month={d.month}
        slot="statement"
        uploadLabel={c.statement.upload}
        accept={ACCEPT}
        disabled={d.closed}
      >
        {d.statements.length === 0 ? <p>{c.statement.none}</p> : null}
        <StatementFiles d={d} />
      </Slot>
    </div>
  );
}

const GAP_LINKS: Partial<Record<GapCode, string>> = {
  INBOX: '/gerant/documents',
  FOREIGN_WITHOUT_DINAR: '/gerant/documents',
  PURCHASE_WITHOUT_DOCUMENT: '/gerant/documents?vue=manquants',
};

function Gaps({ d }: { d: MonthDetail }) {
  if (d.closed || d.checklist.gaps.length === 0) return null;
  return (
    <section className="card gaps" aria-labelledby="gaps-title">
      <h2 id="gaps-title" className="card-title">
        {t.gapsTitle}
      </h2>
      <ul>
        {d.checklist.gaps.map((g) => {
          const text = t.gaps[g.code](g.count);
          const to = GAP_LINKS[g.code];
          const foreign =
            g.code === 'FOREIGN_WITHOUT_DINAR' ? d.inbox.filter((x) => x.proposal?.currency) : [];
          return (
            <li key={g.code}>
              {to ? <Link to={to}>{text}</Link> : text}
              {foreign.length > 0 && (
                <ul>
                  {foreign.map((x) => (
                    <li key={x.id}>{t.foreignItem(x.originalName, x.proposal!.currency!)}</li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RemoteQuestion() {
  const client = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: saveRemoteDeclaration,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: monthsQueryKey });
      await client.invalidateQueries({ queryKey: ['owner'] });
      toast(t.remote.saved);
    },
    onError: () => toast(fr.errors.generic, 'error'),
  });
  return (
    <section className="card remote-question" aria-labelledby="remote-title">
      <h2 id="remote-title" className="card-title">
        {t.remote.title}
      </h2>
      <p>{t.remote.text}</p>
      <div className="remote-actions">
        <button type="button" className="button-secondary" onClick={() => save.mutate(true)}>
          {t.remote.yes}
        </button>
        <button type="button" className="button-secondary" onClick={() => save.mutate(false)}>
          {t.remote.no}
        </button>
      </div>
    </section>
  );
}

function Figures({ d }: { d: MonthDetail }) {
  const f = d.figures;
  const f_ = t.figures;
  const credit = f.newCredit !== '0.000' && f.tvaDue === '0.000';
  const rows: [string, string][] = [
    [f_.tvaCollected, f.tvaCollected],
    [f_.tvaDeductible, f.tvaDeductible],
    ...(f.previousCredit !== '0.000'
      ? [[f_.previousCredit, f.previousCredit] as [string, string]]
      : []),
    credit ? [f_.newCredit, f.newCredit] : [f_.tvaDue, f.tvaDue],
    [f_.rsToPay, f.rsToPay],
    [f_.stamp, f.stampDuty],
  ];
  return (
    <section className="card" aria-labelledby="figures-title">
      <h2 id="figures-title" className="card-title">
        {t.figuresTitle}
      </h2>
      <table className="month-figures">
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td className="num">{dt(value)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{f_.total}</th>
            <td className="num">{dt(f.totalToPay)}</td>
          </tr>
        </tfoot>
      </table>
      {f.rsSuffered !== '0.000' && (
        <p className="card-sub">
          {f_.rsSuffered} : <span className="num">{dt(f.rsSuffered)}</span>
        </p>
      )}
    </section>
  );
}

/** One month: what to deposit, what is missing, and what it means for the taxes. */
export function MonthPage() {
  const { month = '' } = useParams();
  const detail = useQuery({
    queryKey: [...monthsQueryKey, month],
    queryFn: () => fetchMonth(month),
  });
  const d = detail.data;
  const ai = useQuery({ queryKey: aiSettingsQueryKey, queryFn: fetchAiSettings });
  const [checking, setChecking] = useState<DocumentView | null>(null);
  const [closing, setClosing] = useState(false);

  return (
    <div className="page">
      <p className="back-link">
        <Link to="/gerant/mois">{t.back}</Link>
      </p>
      {!d ? (
        <Loading query={detail} />
      ) : (
        <>
          <header className="page-head page-head-actions">
            <div>
              <h1 className="page-title">{monthTitle(d.month)}</h1>
              <p className="page-sub">
                {d.closed ? (
                  <span className="month-closed">
                    <Icon name="lock" size={14} /> {t.closed}
                  </span>
                ) : (
                  <>
                    {t.dueBefore} <span className="due-date">{longDate(d.deadline.dueDate)}</span>
                  </>
                )}
              </p>
            </div>
            {!d.closed && (
              <button type="button" className="button-primary" onClick={() => setClosing(true)}>
                {fr.owner.month.close.button}
              </button>
            )}
          </header>

          {d.remoteDeclaration === null && !d.closed && <RemoteQuestion />}

          {d.figures.provisional && (
            <p className="notice" role="note">
              <Icon name="alert" size={16} />
              {t.provisional}
            </p>
          )}

          <h2 className="section-title">{t.piecesTitle}</h2>
          <Slots d={d} autoRead={Boolean(ai.data?.enabled)} onCheck={setChecking} />
          <Gaps d={d} />

          <section className="card plain" aria-labelledby="plain-title">
            <h2 id="plain-title" className="card-title">
              {t.plainTitle}
            </h2>
            {explainMonth(d).map((s) => (
              <p key={s}>{s}</p>
            ))}
          </section>
          <Figures d={d} />
          {checking && <CertificateSheet doc={checking} onClose={() => setChecking(null)} />}
          {closing && <CloseMonthDialog detail={d} onClose={() => setClosing(false)} />}
        </>
      )}
    </div>
  );
}

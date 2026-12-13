import { useQuery } from '@tanstack/react-query';
import { useState, type DragEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { DocumentView, MissingDocument } from '@compta/domain';
import { ApiError } from '../../api/client';
import { InvoiceDocument } from '../../components/invoice/InvoiceDocument';
import { Icon, type IconName } from '../../components/Icon';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { formatAmount, formatDate } from '../../lib/format';
import { invoiceViewFromTeif } from '@compta/domain';
import { ConfirmDocumentSheet, useDocumentsRefresh } from './ConfirmDocumentSheet';
import { AiReadingSetting } from './AiReadingSetting';
import {
  documentFileUrl,
  documentsQueryKey,
  fetchDocuments,
  fetchDocumentTeif,
  fetchMissing,
  linkDocument,
  missingQueryKey,
  readDocument,
  uploadDocument,
  aiSettingsQueryKey,
  fetchAiSettings,
} from './queries';

const t = fr.owner.documents;
const ACCEPT = '.pdf,.jpg,.jpeg,.png,.xml,application/pdf,image/jpeg,image/png,text/xml';
type Tab = 'inbox' | 'missing' | 'filed';
const TAB_PARAM: Record<Tab, string | null> = {
  inbox: null,
  missing: 'manquants',
  filed: 'classes',
};

const kindLabel = (d: DocumentView) =>
  d.kind === 'receipt'
    ? d.mime === 'application/pdf'
      ? t.kind.pdf
      : t.kind.photo
    : t.kind[d.kind];
const kindIcon = (d: DocumentView): IconName =>
  d.kind === 'receipt' ? (d.mime === 'application/pdf' ? 'receipt' : 'camera') : 'inbox';

/** Sends files one after the other; each may justify a given purchase or payment. */
const READABLE = new Set(['application/pdf', 'image/jpeg', 'image/png']);

/**
 * Sends files one after the other; each may justify a given purchase or payment. With
 * automatic reading on, each new receipt is then read, its row showing "Lecture…".
 */
function useUpload(autoRead: boolean) {
  const toast = useToast();
  const refresh = useDocumentsRefresh();
  const [busy, setBusy] = useState<string | null>(null);
  const [reading, setReading] = useState<ReadonlySet<string>>(new Set());
  const read = async (id: string) => {
    setReading((r) => new Set(r).add(id));
    try {
      const { reading: result } = await readDocument(id);
      if (result.outcome === 'error' || result.outcome === 'timeout') toast(t.readFailed, 'error');
    } catch {
      toast(t.readFailed, 'error');
    } finally {
      setReading((r) => {
        const next = new Set(r);
        next.delete(id);
        return next;
      });
      refresh();
    }
  };
  const upload = async (files: FileList | File[], target?: MissingDocument) => {
    let done = 0;
    const toRead: string[] = [];
    for (const file of Array.from(files)) {
      setBusy(file.name);
      try {
        const doc = await uploadDocument(file);
        if (!target && autoRead && doc.kind === 'receipt' && READABLE.has(doc.mime)) {
          toRead.push(doc.id);
        }
        if (target) {
          await linkDocument(
            doc.id,
            target.kind === 'entry' ? { entryId: target.id } : { bankLineId: target.id },
          );
        }
        done++;
      } catch (e) {
        toast(e instanceof ApiError ? `${file.name} : ${e.message}` : fr.errors.generic, 'error');
      }
    }
    setBusy(null);
    refresh();
    if (done) toast(target ? t.missing.added : t.uploaded(done));
    await Promise.all(toRead.map(read));
  };
  return { upload, busy, reading, read };
}

function Preview({ doc }: { doc: DocumentView }) {
  const teif = useQuery({
    queryKey: [...documentsQueryKey, doc.id, 'teif'],
    queryFn: () => fetchDocumentTeif(doc.id),
    enabled: doc.kind !== 'receipt',
  });
  const url = documentFileUrl(doc.id);
  if (doc.kind !== 'receipt') {
    return teif.data ? (
      <div className="doc-preview doc-preview-invoice">
        <InvoiceDocument view={invoiceViewFromTeif(teif.data.invoice)} compact />
      </div>
    ) : (
      <div className="doc-preview" aria-busy="true" />
    );
  }
  return (
    <div className="doc-preview">
      {doc.mime === 'application/pdf' ? (
        <iframe title={t.previewOf(doc.originalName)} src={url} />
      ) : (
        <img src={url} alt={t.previewOf(doc.originalName)} />
      )}
      <a className="doc-open" href={url} target="_blank" rel="noreferrer">
        <Icon name="expand" size={16} />
        {t.openFile}
      </a>
    </div>
  );
}

function Inbox({
  docs,
  missing,
  onFiles,
  reading,
  onRead,
}: {
  docs: DocumentView[];
  missing: MissingDocument[];
  onFiles: (files: FileList) => void;
  reading: ReadonlySet<string>;
  /** With automatic reading on: reads a receipt already in the inbox. */
  onRead?: (id: string) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const current = docs.find((d) => d.id === selected) ?? docs[0] ?? null;
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) onFiles(e.dataTransfer.files);
  };
  return (
    <div
      className="doc-inbox"
      data-dragging={dragging || undefined}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={onDrop}
    >
      {docs.length === 0 ? (
        <label className="dropzone doc-empty-drop">
          <input
            type="file"
            accept={ACCEPT}
            multiple
            className="visually-hidden"
            onChange={(e) => {
              if (e.target.files?.length) onFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <span className="dropzone-icon" aria-hidden="true">
            <Icon name="upload" size={20} />
          </span>
          <span className="dropzone-text">
            <span className="dropzone-title">{dragging ? t.dropActive : t.emptyInbox}</span>
            <span className="dropzone-hint">{t.dropHint}</span>
          </span>
        </label>
      ) : (
        <div className="doc-layout">
          <ul className="doc-list" aria-label={t.tabs.inbox}>
            {docs.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  className="doc-row"
                  aria-current={d.id === current?.id || undefined}
                  onClick={() => setSelected(d.id)}
                >
                  <Icon name={kindIcon(d)} size={18} />
                  <span className="doc-row-text">
                    <span className="doc-row-name">
                      {d.proposal?.partnerName?.value ?? d.originalName}
                    </span>
                    <span className="doc-row-meta">
                      {reading.has(d.id)
                        ? t.reading
                        : d.proposal?.totalTtc
                          ? `${formatAmount(d.proposal.totalTtc.value)} DT${d.proposal.date ? `, ${formatDate(d.proposal.date.value)}` : ''}`
                          : `${kindLabel(d)}, ${t.addedOn(formatDate(d.createdAt.slice(0, 10)))}`}
                    </span>
                    {d.proposal?.partnerName && (
                      <span className="doc-row-file">{d.originalName}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
            <li className="doc-list-drop">{dragging ? t.dropActive : t.drop}</li>
          </ul>
          {current && (
            <div className="doc-pane" key={current.id}>
              <Preview doc={current} />
              <ConfirmDocumentSheet
                doc={current}
                missing={missing}
                read={
                  onRead && current.kind === 'receipt' && READABLE.has(current.mime)
                    ? { run: () => onRead(current.id), busy: reading.has(current.id) }
                    : undefined
                }
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MissingList({
  items,
  onFiles,
}: {
  items: MissingDocument[];
  onFiles: (files: FileList, target: MissingDocument) => void;
}) {
  if (items.length === 0) return <p className="doc-empty">{t.emptyMissing}</p>;
  return (
    <div className="card table-card">
      <table className="data-table doc-missing">
        <tbody>
          {items.map((m) => (
            <tr key={m.id}>
              <td className="num nowrap">{formatDate(m.date)}</td>
              <td>
                <span className="doc-missing-label">{m.label}</span>
                <span className="doc-row-meta">
                  {m.kind === 'entry' ? t.missing.purchase(m.entryNumber) : t.missing.bank}
                </span>
              </td>
              <td className="num">{formatAmount(m.amount)}</td>
              <td className="doc-missing-action">
                <label className="button-secondary button-small">
                  <input
                    type="file"
                    accept={ACCEPT}
                    className="visually-hidden"
                    aria-label={`${t.missing.add} : ${m.label}`}
                    onChange={(e) => {
                      if (e.target.files?.length) onFiles(e.target.files, m);
                      e.target.value = '';
                    }}
                  />
                  <Icon name="paperclip" size={16} />
                  {t.missing.add}
                </label>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Filed({ docs }: { docs: DocumentView[] }) {
  if (docs.length === 0) return <p className="doc-empty">{t.emptyFiled}</p>;
  return (
    <ul className="card doc-filed">
      {docs.map((d) => (
        <li key={d.id}>
          <Icon name={kindIcon(d)} size={18} />
          <span className="doc-row-text">
            <a href={documentFileUrl(d.id)} target="_blank" rel="noreferrer">
              {d.originalName}
            </a>
            <span className="doc-row-meta">
              {d.entry
                ? t.filed.justifies(d.entry.number, formatDate(d.entry.date))
                : t.filed.bankLine}
            </span>
          </span>
          {d.entryId && (
            <Link to={`/ecritures/${d.entryId}`} className="link-button">
              {t.filed.open}
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The owner's inbox: drop invoices and receipts, check each one, see what is still missing. */
export function DocumentsPage() {
  const [params, setParams] = useSearchParams();
  const tab: Tab =
    params.get('vue') === 'manquants'
      ? 'missing'
      : params.get('vue') === 'classes'
        ? 'filed'
        : 'inbox';
  const inbox = useQuery({
    queryKey: [...documentsQueryKey, 'inbox'],
    queryFn: () => fetchDocuments('inbox'),
  });
  const filed = useQuery({
    queryKey: [...documentsQueryKey, 'linked'],
    queryFn: () => fetchDocuments('linked'),
    enabled: tab === 'filed',
  });
  const missing = useQuery({ queryKey: missingQueryKey, queryFn: fetchMissing });
  const ai = useQuery({ queryKey: aiSettingsQueryKey, queryFn: fetchAiSettings });
  const { upload, busy, reading, read } = useUpload(Boolean(ai.data?.enabled));
  const go = (next: Tab) => {
    const p = new URLSearchParams(params);
    if (TAB_PARAM[next]) p.set('vue', TAB_PARAM[next]!);
    else p.delete('vue');
    setParams(p, { replace: true });
  };
  const counts: Record<Tab, number | undefined> = {
    inbox: inbox.data?.length,
    missing: missing.data?.length,
    filed: undefined,
  };

  return (
    <div className="page">
      <header className="page-head page-head-actions">
        <div>
          <h1 className="page-title">{t.title}</h1>
          <p className="page-sub">{t.sub}</p>
        </div>
        <div className="head-actions">
          <label className="button-primary">
            <input
              type="file"
              accept={ACCEPT}
              capture="environment"
              multiple
              className="visually-hidden"
              aria-label={t.add}
              onChange={(e) => {
                if (e.target.files?.length) void upload(e.target.files);
                e.target.value = '';
              }}
            />
            <Icon name="upload" size={18} />
            {t.add}
          </label>
        </div>
      </header>

      <AiReadingSetting />

      <div className="tabs" role="tablist">
        {(['inbox', 'missing', 'filed'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => go(k)}>
            {t.tabs[k]}
            {counts[k] ? <span className="tab-count num">{counts[k]}</span> : null}
          </button>
        ))}
      </div>

      {busy && (
        <p className="doc-busy" role="status">
          {t.uploading(busy)}
        </p>
      )}

      <div role="tabpanel">
        {tab === 'inbox' && inbox.data && (
          <Inbox
            docs={inbox.data}
            missing={missing.data ?? []}
            onFiles={(files) => void upload(files)}
            reading={reading}
            onRead={ai.data?.enabled ? (id) => void read(id) : undefined}
          />
        )}
        {tab === 'missing' && missing.data && (
          <MissingList
            items={missing.data}
            onFiles={(files, target) => void upload(files, target)}
          />
        )}
        {tab === 'filed' && filed.data && <Filed docs={filed.data} />}
      </div>
    </div>
  );
}

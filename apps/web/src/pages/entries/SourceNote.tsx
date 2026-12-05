import type { Entry, InvoiceView } from '@compta/domain';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api/client';
import { Icon } from '../../components/Icon';
import { InvoiceDialog } from '../../components/invoice/InvoiceDialog';
import { fr } from '../../i18n/fr';

interface EntryInvoice {
  view: InvoiceView;
  source: 'teif' | 'quick' | 'reduced';
}

/** Where an entry came from, with the invoice behind it and the original El Fatoora file. */
export function SourceNote({ entry }: { entry: Entry }) {
  const t = fr.entries;
  const teif = entry.sourceType === 'teif';
  const quick = entry.sourceType === 'quick-sale' || entry.sourceType === 'quick-purchase';
  if (!teif && !quick) return null;
  return (
    <div className="source-note">
      <Icon name={teif ? 'download' : 'receipt'} size={16} />
      <span>{teif ? t.sourceTeif : t.sourceQuick}</span>
      <ViewInvoice entry={entry} />
      {teif && entry.importId && (
        <a href={`/api/imports/${entry.importId}/file`} download>
          {t.downloadXml}
        </a>
      )}
    </div>
  );
}

function ViewInvoice({ entry }: { entry: Entry }) {
  const [open, setOpen] = useState(false);
  const invoice = useQuery({
    queryKey: ['entries', entry.id, 'invoice'],
    queryFn: () => api<EntryInvoice>(`/entries/${entry.id}/invoice`),
    enabled: open,
  });
  return (
    <>
      <button
        type="button"
        className="link-button"
        aria-busy={open && invoice.isPending}
        onClick={() => setOpen(true)}
      >
        {fr.invoice.view}
      </button>
      {open && invoice.isError && (
        <span className="source-note-error" role="alert">
          {fr.invoice.loadError}
        </span>
      )}
      {open && invoice.data && (
        <InvoiceDialog
          view={invoice.data.view}
          xmlHref={entry.importId ? `/api/imports/${entry.importId}/file` : undefined}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

import type { InvoiceView } from '@compta/domain';
import { fr } from '../../i18n/fr';
import { Icon } from '../Icon';
import { Modal } from '../Modal';
import { InvoiceDocument } from './InvoiceDocument';

const t = fr.invoice;

/** Print only the sheet: the page is hidden by `html.printing-invoice` while the dialog prints. */
export function printInvoice() {
  const root = document.documentElement;
  root.classList.add('printing-invoice');
  try {
    window.print();
  } finally {
    root.classList.remove('printing-invoice');
  }
}

/** The invoice full size, with "Imprimer" and, for El Fatoora files, the original XML. */
export function InvoiceDialog({
  view,
  title,
  xmlHref,
  onClose,
}: {
  view: InvoiceView;
  title?: string;
  /** Link to the original El Fatoora file, when there is one. */
  xmlHref?: string;
  onClose: () => void;
}) {
  return (
    <Modal
      title={title ?? `${view.title} ${view.number}`.trim()}
      text={view.source === 'teif' ? t.teifHint : t.controlHint}
      className="modal-invoice"
      onClose={onClose}
    >
      <div className="invoice-dialog-actions">
        {xmlHref && (
          <a className="button-secondary button-small" href={xmlHref} download>
            <Icon name="download" size={16} />
            {t.downloadXml}
          </a>
        )}
        <button type="button" className="button-secondary button-small" onClick={printInvoice}>
          <Icon name="receipt" size={16} />
          {t.print}
        </button>
      </div>
      <InvoiceDocument view={view} />
    </Modal>
  );
}

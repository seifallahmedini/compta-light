import type { Entry } from '@compta/domain';
import { Icon } from '../../components/Icon';
import { fr } from '../../i18n/fr';

/** Where an entry came from, with the original El Fatoora file when it was imported. */
export function SourceNote({ entry }: { entry: Entry }) {
  const t = fr.entries;
  if (entry.sourceType === 'teif') {
    return (
      <p className="source-note">
        <Icon name="download" size={16} />
        <span>{t.sourceTeif}</span>
        {entry.importId && (
          <a href={`/api/imports/${entry.importId}/file`} download>
            {t.downloadXml}
          </a>
        )}
      </p>
    );
  }
  if (entry.sourceType === 'quick-sale' || entry.sourceType === 'quick-purchase') {
    return <p className="source-note">{t.sourceQuick}</p>;
  }
  return null;
}

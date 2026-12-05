import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon } from '../../components/Icon';
import { fr } from '../../i18n/fr';
import { presets, type Range } from './range';
import type { FiscalYear } from '@compta/domain';

interface RangeBarProps {
  range: Range;
  onChange: (range: Range) => void;
  years: FiscalYear[];
  /** Extra controls placed before the period (account or journal choice). */
  children?: ReactNode;
}

/** Period choice for every report: a fiscal year or a month in one pick, or any two dates. */
export function RangeBar({ range, onChange, years, children }: RangeBarProps) {
  const t = fr.reports;
  const options = presets(years);
  const current = options.find((p) => p.from === range.from && p.to === range.to);
  const groups = [...new Set(options.map((o) => o.group))];

  return (
    <div className="card report-bar">
      {children}
      <div className="field report-period">
        <label htmlFor="report-preset">{t.period}</label>
        <select
          id="report-preset"
          className="select"
          value={current?.key ?? 'custom'}
          onChange={(e) => {
            const p = options.find((o) => o.key === e.target.value);
            if (p) onChange({ from: p.from, to: p.to });
          }}
        >
          {!current && <option value="custom">{t.custom}</option>}
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {options
                .filter((o) => o.group === g)
                .map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </div>
      <div className="field report-date">
        <label htmlFor="report-from">{t.from}</label>
        <input
          id="report-from"
          type="date"
          className="date-input"
          value={range.from}
          max={range.to}
          onChange={(e) => e.target.value && onChange({ ...range, from: e.target.value })}
        />
      </div>
      <div className="field report-date">
        <label htmlFor="report-to">{t.to}</label>
        <input
          id="report-to"
          type="date"
          className="date-input"
          value={range.to}
          min={range.from}
          onChange={(e) => e.target.value && onChange({ ...range, to: e.target.value })}
        />
      </div>
    </div>
  );
}

export function NoFiscalYear() {
  return (
    <section className="card empty-state">
      <span className="empty-icon" aria-hidden="true">
        <Icon name="calendar" size={22} />
      </span>
      <p>{fr.reports.noYear}</p>
      <Link to="/exercices?ouvrir=1" className="button-primary">
        {fr.reports.openYear}
      </Link>
    </section>
  );
}

export function EmptyReport() {
  return (
    <section className="card empty-state">
      <span className="empty-icon" aria-hidden="true">
        <Icon name="ledger" size={22} />
      </span>
      <h2>{fr.reports.empty}</h2>
      <p>{fr.reports.emptyHint}</p>
      <Link to="/ecritures" className="button-secondary">
        {fr.nav.entries}
      </Link>
    </section>
  );
}

/** Page header for a report, with its file exports on the right. */
export function ReportHeader({
  title,
  sub,
  csvHref,
}: {
  title: string;
  sub: string;
  /** The CSV export URL; the PDF export is the same report with format=pdf. */
  csvHref?: string;
}) {
  return (
    <header className="page-head page-head-actions">
      <div>
        <h1 className="page-title">{title}</h1>
        <p className="page-sub">{sub}</p>
      </div>
      {csvHref && (
        <div className="head-actions">
          <a
            className="button-secondary button-icon"
            href={csvHref}
            download
            title={fr.reports.exportCsvHint}
            aria-label={fr.reports.exportCsv}
          >
            <Icon name="download" size={16} />
            CSV
          </a>
          <a
            className="button-secondary button-icon"
            href={csvHref.replace('format=csv', 'format=pdf')}
            download
            aria-label={fr.reports.exportPdf}
          >
            <Icon name="download" size={16} />
            PDF
          </a>
        </div>
      )}
    </header>
  );
}

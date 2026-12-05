import { Link } from 'react-router';
import { ApiError } from '../api/client';
import { fr } from '../i18n/fr';
import { Icon } from './Icon';

interface QueryLike {
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
}

/**
 * What a page shows while its data is not there: a loading line (announced to screen readers),
 * or, when the request failed, what went wrong with a way out — never an endless spinner.
 */
export function Loading({ query, notFound }: { query?: QueryLike; notFound?: string }) {
  const t = fr.loading;
  if (query?.isError) {
    const err = query.error;
    if (err instanceof ApiError && err.status === 404) {
      return (
        <div className="card empty-state" role="status">
          <Icon name="search" size={22} />
          <p>{notFound ?? t.notFound}</p>
          <Link className="button-secondary" to="/">
            {t.home}
          </Link>
        </div>
      );
    }
    return (
      <div className="card empty-state" role="alert">
        <Icon name="alert" size={22} />
        <p>
          {t.failed}
          {err instanceof ApiError && err.status < 500 ? ` ${err.message}` : ''}
        </p>
        <button type="button" className="button-secondary" onClick={() => void query.refetch()}>
          {t.retry}
        </button>
      </div>
    );
  }
  return (
    <p className="loading" aria-busy="true" role="status">
      <span className="sr-only">{t.loading}</span>
    </p>
  );
}

/** Any URL that matches no page. */
export function NotFoundPage() {
  return (
    <div className="page">
      <div className="card empty-state">
        <Icon name="search" size={22} />
        <p>{fr.loading.pageNotFound}</p>
        <Link className="button-secondary" to="/">
          {fr.loading.home}
        </Link>
      </div>
    </div>
  );
}

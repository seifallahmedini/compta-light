import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { fr } from '../i18n/fr';
import { Icon } from './Icon';

/** A failed load that a page may not show itself (401 and 404 are handled where they occur). */
const counts = (error: unknown) =>
  !(error instanceof ApiError && (error.status === 401 || error.status === 404));

/**
 * One banner above every page when any data on screen failed to load, with a retry: no section
 * stays silently empty (bank lines, dashboard, account pickers…) because a request failed.
 */
export function QueryErrorBanner() {
  const queryClient = useQueryClient();
  const cache = queryClient.getQueryCache();
  const failing = () =>
    cache
      .findAll({ type: 'active' })
      .some((q) => q.state.status === 'error' && counts(q.state.error));
  const [shown, setShown] = useState(failing);
  useEffect(() => cache.subscribe(() => setShown(failing())), [cache]);

  if (!shown) return null;
  return (
    <div className="query-error-banner" role="alert">
      <Icon name="alert" size={16} />
      <span>{fr.loading.partial}</span>
      <button
        type="button"
        className="button-secondary button-small"
        onClick={() =>
          void queryClient.refetchQueries({
            type: 'active',
            predicate: (q) => q.state.status === 'error',
          })
        }
      >
        {fr.loading.retry}
      </button>
    </div>
  );
}

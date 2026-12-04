import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { EntryForm } from './EntryForm';
import { PostedEntry } from './PostedEntry';
import { entryQueryKey, fetchEntry } from './queries';

export function NewEntryPage() {
  return <EntryForm />;
}

export function EntryPage() {
  const { id } = useParams<{ id: string }>();
  const entry = useQuery({ queryKey: entryQueryKey(id!), queryFn: () => fetchEntry(id!) });
  if (entry.isPending) return <p className="loading" aria-busy="true" />;
  if (!entry.data) return null;
  // key: a draft that gets posted re-renders as the read-only view.
  return entry.data.status === 'posted' ? (
    <PostedEntry key={`p-${entry.data.id}`} entry={entry.data} />
  ) : (
    <EntryForm key={`d-${entry.data.id}`} entry={entry.data} />
  );
}

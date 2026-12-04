import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { UNAUTHORIZED_EVENT } from './api/client';
import { meQueryKey } from './auth/useMe';
import { ToastProvider } from './components/toast/Toasts';

function UnauthorizedListener({ queryClient }: { queryClient: QueryClient }) {
  const navigate = useNavigate();
  useEffect(() => {
    const onUnauthorized = () => {
      queryClient.setQueryData(meQueryKey, null);
      navigate('/connexion', { replace: true });
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [navigate, queryClient]);
  return null;
}

export function AppProviders({
  queryClient,
  children,
}: {
  queryClient: QueryClient;
  children: ReactNode;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <UnauthorizedListener queryClient={queryClient} />
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}

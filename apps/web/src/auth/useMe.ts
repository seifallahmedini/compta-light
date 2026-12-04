import { useQuery } from '@tanstack/react-query';
import type { Me } from '@compta/domain';
import { api, ApiError } from '../api/client';

export const meQueryKey = ['me'] as const;

/** The signed-in user, or null when logged out. */
export function useMe() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: async (): Promise<Me | null> => {
      try {
        return await api<Me>('/auth/me');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
  });
}

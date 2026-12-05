'use client';

import { useCallback, useEffect, useState } from 'react';

import { ApiRequestError } from '@/lib/api-client';

/**
 * Small data-fetching hook.
 *
 * The dashboard, product and ledger screens all need the same loading, error
 * and refetch behaviour, so it lives in one place rather than being repeated.
 */

export interface QueryState<T> {
  data: T | undefined;
  error: ApiRequestError | undefined;
  isLoading: boolean;
  refetch: () => void;
}

export function useQuery<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  deps: unknown[] = [],
): QueryState<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<ApiRequestError | undefined>(undefined);
  const [isSettled, setIsSettled] = useState(false);
  const [nonce, setNonce] = useState(0);

  const refetch = useCallback(() => {
    setNonce((value) => value + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    fetcher(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setData(result);
          setError(undefined);
        }
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) {
          return;
        }

        setError(
          caught instanceof ApiRequestError
            ? caught
            : new ApiRequestError('INTERNAL_ERROR', 'Something went wrong. Please try again.', 500),
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsSettled(true);
        }
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  return { data, error, isLoading: !isSettled, refetch };
}

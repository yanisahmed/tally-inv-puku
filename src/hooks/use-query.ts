'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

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
  /**
   * Re-run the fetcher.
   *
   * The returned promise settles when the new data has been applied, so a
   * caller that has to render the fresh values (an edit form that is remounted
   * after a save) can await it instead of reading a stale snapshot.
   */
  refetch: () => Promise<void>;
}

export function useQuery<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  deps: unknown[] = [],
): QueryState<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<ApiRequestError | undefined>(undefined);
  const [isSettled, setIsSettled] = useState(false);
  const [nonce, setNonce] = useState(0);

  // Each refetch gets its own slot so the promise can settle when that exact
  // run has applied its result.
  const pendingRefetch = useRef<{ nonce: number; resolve: () => void } | null>(null);
  const nonceRef = useRef(nonce);

  // Bumped once a run has applied its result. The effect below watches it, so
  // a waiting refetch settles only after the render that carries the new
  // value has been committed.
  const [appliedNonce, setAppliedNonce] = useState(-1);

  const refetch = useCallback(() => {
    const next = nonceRef.current + 1;
    nonceRef.current = next;

    // A superseded refetch never resolves on its own; settle it now.
    pendingRefetch.current?.resolve();
    pendingRefetch.current = null;

    setNonce(next);

    return new Promise<void>((resolve) => {
      pendingRefetch.current = { nonce: next, resolve };
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    fetcher(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setData(result);
          setError(undefined);
          setAppliedNonce(nonce);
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
        setAppliedNonce(nonce);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsSettled(true);
        }
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  // The run for `nonce` has applied its result. Settle the refetch that asked
  // for it, so a caller that awaits `refetch()` reads the new value.
  useEffect(() => {
    if (appliedNonce !== nonce) {
      return;
    }

    if (pendingRefetch.current?.nonce === nonce) {
      pendingRefetch.current.resolve();
      pendingRefetch.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedNonce]);

  return { data, error, isLoading: !isSettled, refetch };
}

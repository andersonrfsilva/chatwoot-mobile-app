import { useCallback, useRef } from 'react';

/**
 * Page cursor for the conversation list. The cursor only advances after the requested page
 * succeeded, so a failed page is retried instead of skipped, and overlapping end-reached events
 * cannot request the same page twice. `reset` starts a new generation (account/filter/refresh):
 * results of requests from an older generation are ignored.
 */
export const useConversationPaging = (fetchPage: (page: number) => Promise<boolean>) => {
  const pageRef = useRef(1);
  const inFlightRef = useRef(false);
  const generationRef = useRef(0);
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;

  const reset = useCallback(() => {
    generationRef.current += 1;
    pageRef.current = 1;
    inFlightRef.current = false;
  }, []);

  const loadMore = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    const generation = generationRef.current;
    const next = pageRef.current + 1;
    const succeeded = await fetchRef.current(next);
    if (generation !== generationRef.current) return;
    inFlightRef.current = false;
    if (succeeded) pageRef.current = next;
  }, []);

  return { reset, loadMore };
};

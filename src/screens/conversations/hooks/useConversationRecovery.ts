import { useCallback, useEffect, useRef } from 'react';
import actionCableConnector from '@/utils/actionCable';

type RecoveryRequest = Promise<{ meta: { requestStatus: string } }> & { abort: () => void };

/**
 * Refreshes the first page of the list after a realtime reconnect.
 *
 * Every reconnect signal marks the list dirty, even while a recovery is already in flight, and the
 * mark is only consumed by a refresh that succeeded for the current scope. A refresh that fails or
 * is aborted (blur, scope change) leaves the list dirty so it runs again on focus; a failure is
 * not retried on its own.
 */
export const useConversationRecovery = ({
  isFocused,
  scopeKey,
  start,
}: {
  isFocused: boolean;
  /** Identity of everything the refresh depends on (account, session, filters). */
  scopeKey: string;
  start: () => RecoveryRequest;
}) => {
  const dirtyRef = useRef(false);
  const startRef = useRef(start);
  startRef.current = start;
  const signalRef = useRef(() => {});

  useEffect(() => {
    let active = true;
    let current: RecoveryRequest | null = null;

    const refresh = async () => {
      if (!active || current) return;
      dirtyRef.current = false;
      const request = startRef.current();
      current = request;
      const result = await request;
      if (current === request) current = null;
      if (result.meta.requestStatus !== 'fulfilled') {
        dirtyRef.current = true;
        return;
      }
      if (active && dirtyRef.current && isFocused) refresh();
    };
    const onSignal = () => {
      dirtyRef.current = true;
      if (isFocused) refresh();
    };
    signalRef.current = onSignal;
    const unsubscribe = actionCableConnector.subscribeToReconnect(onSignal);
    if (isFocused && dirtyRef.current) refresh();
    return () => {
      active = false;
      unsubscribe();
      current?.abort();
      current = null;
      signalRef.current = () => {};
    };
  }, [scopeKey, isFocused]);

  // Same invalidation as a reconnect signal, e.g. when the app returns to the foreground.
  return useCallback(() => signalRef.current(), []);
};

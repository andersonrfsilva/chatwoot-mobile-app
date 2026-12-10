import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppSelector, useAppDispatch } from '@/hooks';
import { useChatWindowContext, useRefsContext } from '@/context';
import { AppState, Platform, View, ActivityIndicator } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { KeyboardGestureArea } from 'react-native-keyboard-controller';
import useDeepCompareEffect from 'use-deep-compare-effect';
import {
  getMessagesByConversationId,
  selectConversationById,
  selectIsAllNewerMessagesFetched,
  selectIsLoadingMessages,
} from '@/store/conversation/conversationSelectors';
import { conversationActions } from '@/store/conversation/conversationActions';
import { selectAttachments } from '@/store/conversation/sendMessageSlice';
import { Animated } from 'react-native';
import { isAnEmailChannel } from '@/utils';
import { MessagesList } from './MessagesList';
import { useScrollToMessage } from './useScrollToMessage';
import { useTailwind } from '@/theme/useTailwind';
import { conversationParticipantActions } from '@/store/conversation-participant/conversationParticipantActions';
import { createMessageRowBuilder } from './messageRows';
import { isGroupIdentifier } from '../message-item/groupSender';
import { selectInboxById } from '@/store/inbox/inboxSelectors';
import {
  selectCurrentUserAccountId,
  selectPubSubToken,
  selectUserId,
} from '@/store/auth/authSelectors';
import { selectCompactChat, selectWebSocketUrl } from '@/store/settings/settingsSelectors';
import actionCableConnector from '@/utils/actionCable';
import { usePaneRightInset } from '@/navigation/split/usePaneRightInset';

type RecoveryRequest = Promise<unknown> & { abort: () => void };
const activeRecoveries = new Map<
  string,
  { cursor: number | null; request: RecoveryRequest; users: number }
>();

const PlatformSpecificKeyboardWrapperComponent =
  Platform.OS === 'android' ? Animated.View : KeyboardGestureArea;

export const MessagesListContainer = () => {
  const tailwind = useTailwind();
  const paneRightInset = usePaneRightInset();
  const appState = useRef(AppState.currentState);
  const isFocused = useIsFocused();
  const { conversationId, messageId, scrollToMessageId, setScrollToMessageId } =
    useChatWindowContext();
  const dispatch = useAppDispatch();
  const listKey = messageId ? `search-${messageId}` : 'normal-chat';
  // Readiness belongs to one mounted list: a new target remounts the list, so its readiness
  // must be false from the first render with that target, not after an effect.
  const [readyListKey, setReadyListKey] = useState<string | null>(null);
  const isFlashListReady = readyListKey === listKey;
  const setFlashListReady = useCallback(
    (ready: boolean) => setReadyListKey(ready ? listKey : null),
    [listKey],
  );
  // True while a search jump is loading both sides of the target, so the list is
  // mounted once with stable data (avoids the target index shifting mid-load).
  const [isSearchLoading, setIsSearchLoading] = useState(!!messageId);
  // Page requests of this list, aborted when navigating to another target or conversation
  // so a stale response can't settle state for a window that is gone.
  const inFlightFetchesRef = useRef(new Set<{ abort: () => void }>());

  const conversation = useAppSelector(state => selectConversationById(state, conversationId));
  const isAllNewerMessagesFetched = useAppSelector(state =>
    selectIsAllNewerMessagesFetched(state, conversationId),
  );
  const isLoadingMessages = useAppSelector(state => selectIsLoadingMessages(state, conversationId));
  const messages = useAppSelector(state => getMessagesByConversationId(state, { conversationId }));
  const attachments = useAppSelector(selectAttachments);
  const accountId = useAppSelector(selectCurrentUserAccountId);
  const token = useAppSelector(selectPubSubToken);
  const userId = useAppSelector(selectUserId);
  const socketUrl = useAppSelector(selectWebSocketUrl);
  const cursorRef = useRef<number | null>(null);
  const frozenCursorRef = useRef<number | null | undefined>(undefined);
  const recoveryRef = useRef<{ abort: () => void } | null>(null);
  const recoveryGenerationRef = useRef(0);
  const identity = `${accountId}:${userId}:${token}:${socketUrl}:${conversationId}`;
  const identityRef = useRef(identity);
  if (identityRef.current !== identity) {
    identityRef.current = identity;
    cursorRef.current = null;
    frozenCursorRef.current = undefined;
  }
  if (isAllNewerMessagesFetched && frozenCursorRef.current === undefined && !recoveryRef.current) {
    cursorRef.current = messages.reduce<number | null>(
      (cursor, message) =>
        typeof message.id === 'number' && message.id > (cursor ?? 0) ? message.id : cursor,
      null,
    );
  }

  const { setAddMenuOptionSheetState } = useChatWindowContext();
  const { messageListRef } = useRefsContext();

  useDeepCompareEffect(() => {
    setAddMenuOptionSheetState(false);
  }, [attachments]);

  useEffect(() => {
    if (conversation) {
      dispatch(conversationActions.markMessageRead({ conversationId }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchPage = useCallback(
    (payload: Parameters<typeof conversationActions.fetchPreviousMessages>[0]) => {
      const request = dispatch(conversationActions.fetchPreviousMessages(payload));
      const inFlight = inFlightFetchesRef.current;
      inFlight.add(request);
      request.finally(() => inFlight.delete(request));
      return request;
    },
    [dispatch],
  );

  const loadSearchWindow = useCallback(
    async (targetMessageId: number) => {
      // Search navigation: load a count-based window around the target (ID
      // spans are unreliable because message ids are global across all
      // conversations). First the target + older messages (resets the list),
      // then a page of newer messages so the target has context on both sides.
      const resetResult = await fetchPage({
        conversationId,
        beforeId: targetMessageId + 1,
        resetMessages: true,
      });
      // Aborted because a newer target or conversation took over; skip the
      // follow-up fetch so stale data can't land on the current window.
      if (
        conversationActions.fetchPreviousMessages.rejected.match(resetResult) &&
        resetResult.meta.aborted
      ) {
        return;
      }
      await fetchPage({ conversationId, afterId: targetMessageId });
    },
    [conversationId, fetchPage],
  );

  useEffect(() => {
    let active = true;
    const freeze = () => {
      recoveryGenerationRef.current += 1;
      if (frozenCursorRef.current === undefined) frozenCursorRef.current = cursorRef.current;
    };
    const recover = async () => {
      if (
        !active ||
        recoveryRef.current ||
        !isAllNewerMessagesFetched ||
        isSearchLoading ||
        !isFocused ||
        appState.current !== 'active'
      )
        return;
      if (frozenCursorRef.current === undefined) frozenCursorRef.current = cursorRef.current;
      const generation = recoveryGenerationRef.current;
      const cursor = frozenCursorRef.current ?? null;
      let shared = activeRecoveries.get(identity);
      if (shared && shared.cursor !== cursor) {
        let cancelled = false;
        const waiting = {
          abort: () => {
            cancelled = true;
          },
        };
        recoveryRef.current = waiting;
        await shared.request;
        if (recoveryRef.current === waiting) recoveryRef.current = null;
        if (active && !cancelled) recover();
        return;
      }
      if (!shared) {
        const request = dispatch(
          conversationActions.recoverMessages({ conversationId, afterId: cursor }),
        );
        shared = { cursor, request, users: 0 };
        activeRecoveries.set(identity, shared);
        const entry = shared;
        request.then(() => {
          if (activeRecoveries.get(identity) === entry) activeRecoveries.delete(identity);
        });
      }
      const entry = shared;
      entry.users += 1;
      let released = false;
      const subscription = {
        abort: () => {
          if (released) return;
          released = true;
          entry.users -= 1;
          if (entry.users === 0 && activeRecoveries.get(identity) === entry) {
            activeRecoveries.delete(identity);
            entry.request.abort();
          }
        },
      };
      recoveryRef.current = subscription;
      const result = await entry.request;
      subscription.abort();
      if (recoveryRef.current === subscription) recoveryRef.current = null;
      if (!active || !conversationActions.recoverMessages.fulfilled.match(result)) return;
      if (generation !== recoveryGenerationRef.current) {
        recover();
        return;
      }
      cursorRef.current =
        result.payload.messages.reduce(
          (max, message) => (typeof message.id === 'number' ? Math.max(max, message.id) : max),
          frozenCursorRef.current ?? 0,
        ) || null;
      frozenCursorRef.current = undefined;
      console.log('ActionCable messages recovered:', result.payload.messages.length);
    };
    const unsubscribeDisconnect = actionCableConnector.subscribeToDisconnect(freeze);
    const unsubscribeReconnect = actionCableConnector.subscribeToReconnect(recover);
    const listener = AppState.addEventListener('change', nextState => {
      const wasActive = appState.current === 'active';
      appState.current = nextState;
      if (nextState !== 'active') freeze();
      else if (!wasActive) recover();
    });
    if (frozenCursorRef.current !== undefined) recover();
    return () => {
      active = false;
      recoveryRef.current?.abort();
      recoveryRef.current = null;
      unsubscribeDisconnect();
      unsubscribeReconnect();
      listener.remove();
    };
  }, [
    identity,
    accountId,
    token,
    userId,
    socketUrl,
    conversationId,
    messageId,
    dispatch,
    isAllNewerMessagesFetched,
    isSearchLoading,
    isFocused,
  ]);

  // Inverted list: older history is at the end of the data, fetched when the
  // user scrolls to the bottom (visually the top). The page cursor and the in-flight
  // check are resolved by the store when the request is dispatched.
  const onEndReached = useCallback(() => {
    if (isFlashListReady) fetchPage({ conversationId, direction: 'older' });
  }, [isFlashListReady, fetchPage, conversationId]);

  // After a search jump the loaded window can sit before the latest messages;
  // page newer ones in when the user scrolls to the newest edge (visually the
  // bottom). No-op on a normal chat, which is already at the latest.
  const onStartReached = useCallback(() => {
    if (isFlashListReady) fetchPage({ conversationId, direction: 'newer' });
  }, [isFlashListReady, fetchPage, conversationId]);

  useEffect(() => {
    let active = true;
    const inFlight = inFlightFetchesRef.current;
    if (messageId) {
      setIsSearchLoading(true);
      loadSearchWindow(messageId).finally(() => {
        if (active) setIsSearchLoading(false);
      });
    } else {
      fetchPage({ conversationId, beforeId: null });
    }
    dispatch(conversationParticipantActions.index({ conversationId }));
    return () => {
      active = false;
      inFlight.forEach(request => request.abort());
      inFlight.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, messageId]);

  const buildRows = useMemo(createMessageRowBuilder, []);
  const compact = useAppSelector(selectCompactChat);
  // Participant-aware runs belong to the WhatsApp-style compact view only.
  const isGroup = compact && isGroupIdentifier(conversation?.meta?.sender?.identifier);
  const messagesWithGrouping = useMemo(
    () => buildRows(messages, isGroup),
    [buildRows, messages, isGroup],
  );

  const { inboxId } = conversation || {};
  const inbox = useAppSelector(state => (inboxId ? selectInboxById(state, inboxId) : undefined));
  const isEmailInbox = isAnEmailChannel(inbox);

  const clearScrollToMessageId = useCallback(
    () => setScrollToMessageId(undefined),
    [setScrollToMessageId],
  );

  const { highlightedMessageId, isListVisible } = useScrollToMessage({
    messageId,
    scrollToMessageId,
    clearScrollToMessageId,
    messages: messagesWithGrouping,
    messageListRef,
    isFlashListReady,
    isLoadingMessages,
  });

  // For search navigation, keep the loader up while both sides of the target load
  // so the list mounts once with stable data. Gated on isSearchLoading only: once
  // loading settles the list renders even with no messages, so an empty or deleted
  // target lands on a recoverable empty state instead of a permanent spinner.
  if (messageId && isSearchLoading) {
    return (
      <View style={tailwind.style('flex-1 bg-white justify-center items-center')}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <PlatformSpecificKeyboardWrapperComponent
      style={tailwind.style('flex-1 bg-white')}
      interpolator="linear">
      <View
        style={[
          tailwind.style('flex-1'),
          { paddingRight: paneRightInset },
          !isListVisible && messageId ? { opacity: 0 } : {},
        ]}>
        <MessagesList
          // Key forces remount when messageId changes, ensuring correct scroll position
          key={listKey}
          messages={messagesWithGrouping}
          isFlashListReady={isFlashListReady}
          setFlashListReady={setFlashListReady}
          onEndReached={onEndReached}
          onStartReached={onStartReached}
          isEmailInbox={isEmailInbox}
          currentUserId={userId as number}
          isSearchNavigation={messageId !== undefined}
          highlightedMessageId={highlightedMessageId}
        />
      </View>
      {!isListVisible && messageId && (
        <View
          pointerEvents="none"
          style={tailwind.style('flex-1 bg-white justify-center items-center absolute inset-0')}>
          <ActivityIndicator />
        </View>
      )}
    </PlatformSpecificKeyboardWrapperComponent>
  );
};

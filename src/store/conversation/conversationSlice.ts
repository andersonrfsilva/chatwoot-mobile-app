import { createSlice, createEntityAdapter } from '@reduxjs/toolkit';
import { Conversation } from '@/types/Conversation';
import { conversationActions } from './conversationActions';
import { updateContact } from '../contact/contactSlice';
import {
  EMPTY_MESSAGE_WINDOW,
  MESSAGE_PAGE_SIZE,
  createMessageRequest,
  getPageEdges,
  getPageKind,
  isInitialPage,
  isLocalAttempt,
  keepLocalAttempts,
  mergeMessages,
  reconcileSnapshotMessages,
} from '@/utils/conversationUtils';

import { CONTENT_TYPES, MESSAGE_STATUS, MESSAGE_TYPES } from '@/constants';
import { Message } from '@/types/Message';
import type { Contact } from '@/types/Contact';
import type { MessageWindow, PendingMessage } from './conversationTypes';

export interface ConversationState {
  meta: {
    mineCount: number;
    unassignedCount: number;
    allCount: number;
  };
  error: string | null;
  isLoadingConversations: boolean;
  isAllConversationsFetched: boolean;
  // History pagination per conversation: a slow page of one chat must not touch another.
  windows: Record<number, MessageWindow>;
  isConversationFetching: boolean;
  isChangingConversationStatus: boolean;
}

export const conversationAdapter = createEntityAdapter<Conversation>();

const initialState = conversationAdapter.getInitialState<ConversationState>({
  meta: {
    mineCount: 0,
    unassignedCount: 0,
    allCount: 0,
  },
  error: null,
  isLoadingConversations: false,
  isAllConversationsFetched: false,
  windows: {},
  isConversationFetching: false,
  isChangingConversationStatus: false,
});

const getWindow = (state: { windows: Record<number, MessageWindow> }, conversationId: number) =>
  state.windows[conversationId] ?? EMPTY_MESSAGE_WINDOW;

const ensureWindow = (state: { windows: Record<number, MessageWindow> }, conversationId: number) =>
  (state.windows[conversationId] ??= { ...EMPTY_MESSAGE_WINDOW, requests: {} });

const isOutdatedConversationUpdate = (
  existingConversation: Conversation | undefined,
  incomingConversation: Conversation,
) => {
  const existingUpdatedAt = existingConversation?.updatedAt;
  const incomingUpdatedAt = incomingConversation.updatedAt;

  return (
    typeof existingUpdatedAt === 'number' &&
    typeof incomingUpdatedAt === 'number' &&
    incomingUpdatedAt < existingUpdatedAt
  );
};

const shouldKeepLocalStatusMarker = (
  existingConversation: Conversation | undefined,
  incomingConversation: Conversation,
): existingConversation is Conversation => {
  const localStatusUpdatedAt = existingConversation?.localStatusUpdatedAt;
  const existingUpdatedAt = existingConversation?.updatedAt;
  const incomingUpdatedAt = incomingConversation.updatedAt;

  return (
    typeof localStatusUpdatedAt === 'number' &&
    typeof existingUpdatedAt === 'number' &&
    typeof incomingUpdatedAt === 'number' &&
    localStatusUpdatedAt === existingUpdatedAt &&
    incomingUpdatedAt <= localStatusUpdatedAt
  );
};

const shouldPreserveLocalStatus = (
  existingConversation: Conversation | undefined,
  incomingConversation: Conversation,
) => {
  return (
    shouldKeepLocalStatusMarker(existingConversation, incomingConversation) &&
    existingConversation?.status !== incomingConversation.status &&
    existingConversation?.localStatusPreviousStatus === incomingConversation.status
  );
};

const preserveLocalStatus = (
  existingConversation: Conversation | undefined,
  incomingConversation: Conversation,
) => {
  if (!shouldKeepLocalStatusMarker(existingConversation, incomingConversation)) {
    return {
      ...incomingConversation,
      localStatusUpdatedAt: undefined,
      localStatusPreviousStatus: undefined,
    };
  }

  if (!shouldPreserveLocalStatus(existingConversation, incomingConversation)) {
    return {
      ...incomingConversation,
      localStatusUpdatedAt: existingConversation?.localStatusUpdatedAt,
      localStatusPreviousStatus: existingConversation?.localStatusPreviousStatus,
    };
  }

  return {
    ...incomingConversation,
    status: existingConversation.status,
    snoozedUntil: existingConversation.snoozedUntil,
    localStatusUpdatedAt: existingConversation.localStatusUpdatedAt,
    localStatusPreviousStatus: existingConversation.localStatusPreviousStatus,
  };
};

// Delivery states a late creation acknowledgment must not downgrade back to "sent".
const SETTLED_STATUSES = [MESSAGE_STATUS.DELIVERED, MESSAGE_STATUS.READ, MESSAGE_STATUS.FAILED];

const resolveLiveMessage = (existing: Message, incoming: Message): Message | null => {
  // A transport failure only applies to an attempt the server has not confirmed yet.
  if (
    incoming.status === MESSAGE_STATUS.FAILED &&
    isLocalAttempt(incoming) &&
    !isLocalAttempt(existing)
  ) {
    return null;
  }
  if (
    incoming.status === MESSAGE_STATUS.SENT &&
    existing.id === incoming.id &&
    SETTLED_STATUSES.includes(existing.status as string)
  ) {
    return { ...incoming, status: existing.status };
  }
  return incoming;
};

// Fetched pages hold server state: an optimistic row gives way to its server copy, and a row that
// is already held stays as it is unless it is a voice call whose status may have moved on.
const resolveFetchedMessage = (existing: Message, incoming: Message): Message | null =>
  existing.id !== incoming.id || incoming.contentType === CONTENT_TYPES.VOICE_CALL
    ? incoming
    : null;

// Conversation-level state shared by realtime and recovery ingestion. A message older than the
// newest one known is history: it must not reopen the reply window or move the timestamp back.
const applyMessageActivity = (conversation: Conversation, message: PendingMessage | Message) => {
  const isOlder =
    typeof conversation.timestamp === 'number' && message.createdAt < conversation.timestamp;
  if (!isOlder) {
    if (message.messageType === MESSAGE_TYPES.INCOMING) conversation.canReply = true;
    conversation.timestamp = message.createdAt;
  }
  const unreadCount = (message as Message).conversation?.unreadCount;
  if (typeof unreadCount === 'number') conversation.unreadCount = unreadCount;
};

const upsertLiveMessage = (conversation: Conversation, message: PendingMessage | Message) => {
  mergeMessages(conversation.messages, [message], resolveLiveMessage);
  applyMessageActivity(conversation, message);
};

const conversationSlice = createSlice({
  name: 'conversation',
  initialState,
  reducers: {
    clearAllConversations: state => {
      conversationAdapter.removeAll(state);
      state.windows = {};
    },
    addConversation: (state, action) => {
      const conversation = action.payload;
      conversationAdapter.addOne(state, conversation);
    },
    updateConversation: (state, action) => {
      const conversation = action.payload as Conversation;
      const conversationIds = conversationAdapter.getSelectors().selectIds(state);
      if (conversationIds.includes(conversation.id)) {
        const existingConversation = state.entities[conversation.id];
        if (isOutdatedConversationUpdate(existingConversation, conversation)) {
          return;
        }

        const { messages, ...conversationAttributes } = preserveLocalStatus(
          existingConversation,
          conversation,
        );
        conversationAdapter.updateOne(state, {
          id: conversation.id,
          changes: conversationAttributes,
        });
      } else {
        conversationAdapter.addOne(state, conversation);
      }
    },
    addOrUpdateMessage: (state, action) => {
      const message = action.payload as PendingMessage | Message;
      const { conversationId } = message;
      if (!conversationId) {
        return;
      }

      // If the conversation is not present in the store, we don't need to add the message
      const conversation = state.entities[conversationId];
      if (!conversation) {
        return;
      }
      upsertLiveMessage(conversation, message);
    },
    // A message created on the server: the same upsert plus the conversation's last activity.
    messageCreated: (state, action) => {
      const message = action.payload as Message;
      const conversation = message.conversationId ? state.entities[message.conversationId] : null;
      if (!conversation) {
        return;
      }
      upsertLiveMessage(conversation, message);
      const lastActivityAt = message.conversation?.lastActivityAt;
      if (typeof lastActivityAt === 'number') conversation.lastActivityAt = lastActivityAt;
    },
  },
  extraReducers: builder => {
    builder
      // `contact.updated` (ActionCable) and contact refreshes: keep the contact embedded in
      // each conversation current, e.g. the WhatsApp group roster in its custom attributes.
      .addCase(updateContact, (state, action) => {
        const contact = action.payload as Contact | undefined;
        if (!contact?.id) return;
        for (const conversation of Object.values(state.entities)) {
          const sender = conversation?.meta?.sender;
          if (sender?.id === contact.id) {
            conversation.meta.sender = { ...sender, ...contact };
          }
        }
      })
      .addCase(conversationActions.fetchConversations.pending, state => {
        state.error = null;
        state.isLoadingConversations = true;
      })
      .addCase(conversationActions.fetchConversations.fulfilled, (state, action) => {
        const { conversations, meta } = action.payload;
        const conversationsToUpsert = conversations.filter(
          conversation =>
            !isOutdatedConversationUpdate(state.entities[conversation.id], conversation),
        );
        conversationAdapter.upsertMany(
          state,
          conversationsToUpsert.map(conversation => {
            const existing = state.entities[conversation.id];
            const incoming = preserveLocalStatus(existing, conversation);
            if (!action.meta.arg.recovery && existing) {
              // Keep unsent and newer rows; a search window must not gain a detached latest row.
              return {
                ...incoming,
                messages: getWindow(state, existing.id).newerExhausted
                  ? reconcileSnapshotMessages(existing.messages, incoming.messages, false)
                  : existing.messages,
              };
            }
            return action.meta.arg.recovery && existing
              ? {
                  ...incoming,
                  messages: existing.messages,
                  meta: {
                    ...existing.meta,
                    ...incoming.meta,
                    ...(incoming.meta?.sender && {
                      sender: { ...existing.meta?.sender, ...incoming.meta.sender },
                    }),
                    ...(incoming.meta?.assignee && {
                      assignee: { ...existing.meta?.assignee, ...incoming.meta.assignee },
                    }),
                    ...(incoming.meta?.team && {
                      team: { ...existing.meta?.team, ...incoming.meta.team },
                    }),
                  },
                  additionalAttributes: {
                    ...existing.additionalAttributes,
                    ...incoming.additionalAttributes,
                  },
                }
              : incoming;
          }),
        );
        state.isLoadingConversations = false;
        state.isAllConversationsFetched = conversations.length < 20 || false;
        state.meta = meta;
      })
      .addCase(conversationActions.fetchConversations.rejected, (state, { error }) => {
        state.isLoadingConversations = false;
      })
      .addCase(conversationActions.fetchConversation.pending, state => {
        state.error = null;
        state.isConversationFetching = true;
      })
      .addCase(conversationActions.fetchConversation.fulfilled, (state, { payload }) => {
        const { conversation } = payload;
        if (isOutdatedConversationUpdate(state.entities[conversation.id], conversation)) {
          state.isConversationFetching = false;
          return;
        }

        const existing = state.entities[conversation.id];
        const incoming = preserveLocalStatus(existing, conversation);
        conversationAdapter.upsertOne(
          state,
          existing
            ? {
                ...incoming,
                messages: reconcileSnapshotMessages(existing.messages, incoming.messages, true),
              }
            : incoming,
        );
        state.isConversationFetching = false;
        // The snapshot replaced the loaded history, so paging back restarts from its oldest row.
        const window = ensureWindow(state, conversation.id);
        const { oldest } = getPageEdges(incoming.messages ?? []);
        window.olderExhausted = false;
        if (oldest !== null) window.olderCursor = oldest;
      })
      .addCase(conversationActions.fetchConversation.rejected, (state, action) => {
        // Ignore responses fenced during an account switch; a fresh fetch is already running.
        if (action.error?.name === 'CanceledError') {
          return;
        }
        state.isConversationFetching = false;
        state.error = state.error || 'Unable to load conversation';
      })
      .addCase(conversationActions.recoverMessages.fulfilled, (state, { payload }) => {
        const conversation = state.entities[payload.conversationId];
        const window = getWindow(state, payload.conversationId);
        // Rows recovered for another window would land beside history that does not lead to them.
        if (
          !conversation ||
          !window.newerExhausted ||
          (payload.windowId !== undefined && payload.windowId !== window.id)
        )
          return;
        const { changed, inserted } = mergeMessages(
          conversation.messages,
          payload.messages,
          resolveFetchedMessage,
        );
        if (changed) conversation.messages.sort((a, b) => b.createdAt - a.createdAt);
        inserted.forEach(message => applyMessageActivity(conversation, message));
        conversation.meta = { ...conversation.meta, ...payload.meta };
      })
      .addCase(conversationActions.fetchPreviousMessages.pending, (state, action) => {
        const { conversationId } = action.meta.arg;
        const kind = getPageKind(action.meta.arg);
        const window = ensureWindow(state, conversationId);
        if (kind === 'reset') {
          // A new window: requests started before it are stale and the latest rows are not loaded.
          window.id += 1;
          window.newerExhausted = false;
        }
        window.requests[action.meta.requestId] = createMessageRequest(kind, window.id);
      })
      .addCase(conversationActions.fetchPreviousMessages.fulfilled, (state, action) => {
        const { messages, conversationId, meta: responseMeta } = action.payload;
        const window = state.windows[conversationId];
        const request = window?.requests[action.meta.requestId];
        if (request) delete window.requests[action.meta.requestId];
        // Only the request that belongs to the current window may change it.
        if (request && request.windowId !== window.id) return;
        const conversation = state.entities[conversationId];
        if (!conversation) {
          return;
        }
        const arg = action.meta.arg;
        const { beforeId } = arg;
        const kind = getPageKind(arg);
        const target = ensureWindow(state, conversationId);
        const edges = getPageEdges(messages);
        const isExhausted = messages.length < MESSAGE_PAGE_SIZE;

        if (kind === 'reset') {
          // Search navigation: replace the list with the target + older window so
          // there is no gap with previously loaded messages. Newer messages are
          // fetched separately and paged in on scroll-down.
          // Unsent attempts are kept: they are the only retry copy and are not part of any window.
          conversation.messages = [
            ...messages,
            ...keepLocalAttempts(conversation.messages, messages),
          ].sort((a, b) => b.createdAt - a.createdAt);
          target.olderExhausted = isExhausted;
          target.olderCursor = edges.oldest;
          // The window ends at the target even when the page holds nothing (deleted target).
          target.newerCursor = edges.newest ?? (beforeId != null ? beforeId - 1 : null);
          target.newerExhausted = false;
        } else if (kind === 'newer') {
          // Load newer: merge, dedupe, sort newest-first.
          const { changed } = mergeMessages(conversation.messages, messages, resolveFetchedMessage);
          if (changed) conversation.messages.sort((a, b) => b.createdAt - a.createdAt);
          if (edges.newest !== null) target.newerCursor = edges.newest;
          target.newerExhausted = isExhausted;
        } else {
          // Fetched calls can carry newer statuses.
          mergeMessages(conversation.messages, messages, resolveFetchedMessage, true);
          if (edges.oldest !== null) target.olderCursor = edges.oldest;
          target.olderExhausted = isExhausted;
          // A first load (no cursor) lands on the latest messages.
          if (isInitialPage(arg)) {
            target.newerExhausted = true;
            target.newerCursor = null;
          }
        }

        conversation.meta = {
          ...conversation.meta,
          ...responseMeta,
        };
      })
      .addCase(conversationActions.fetchPreviousMessages.rejected, (state, action) => {
        const window = state.windows[action.meta.arg.conversationId];
        if (window) delete window.requests[action.meta.requestId];
      })
      .addCase(conversationActions.toggleConversationStatus.pending, (state, action) => {
        state.isChangingConversationStatus = true;
      })
      .addCase(conversationActions.toggleConversationStatus.fulfilled, (state, { payload }) => {
        const { conversationId, currentStatus, snoozedUntil } = payload;
        const conversation = state.entities[conversationId];
        if (!conversation) {
          return;
        }
        conversation.localStatusPreviousStatus = conversation.status;
        conversation.status = currentStatus;
        conversation.snoozedUntil = snoozedUntil;
        conversation.localStatusUpdatedAt = conversation.updatedAt;
        state.isChangingConversationStatus = false;
      })
      .addCase(conversationActions.toggleConversationStatus.rejected, state => {
        state.isChangingConversationStatus = false;
      })
      .addCase(conversationActions.updateCustomAttributes.fulfilled, (state, { payload }) => {
        const conversation = state.entities[payload.conversationId];
        if (conversation) {
          conversation.customAttributes = payload.customAttributes;
        }
      })
      .addCase(conversationActions.muteConversation.fulfilled, (state, action) => {
        const { conversationId } = action.payload;
        const conversation = state.entities[conversationId];
        if (!conversation) {
          return;
        }
        conversation.muted = true;
      })
      .addCase(conversationActions.unmuteConversation.fulfilled, (state, action) => {
        const { conversationId } = action.payload;
        const conversation = state.entities[conversationId];
        if (!conversation) {
          return;
        }
        conversation.muted = false;
      })
      .addCase(conversationActions.markMessagesUnread.fulfilled, (state, action) => {
        const { conversationId, unreadCount, agentLastSeenAt } = action.payload;
        const conversation = state.entities[conversationId];
        if (!conversation) {
          return;
        }
        conversation.unreadCount = unreadCount;
        conversation.agentLastSeenAt = agentLastSeenAt;
      })
      .addCase(conversationActions.markMessageRead.fulfilled, (state, action) => {
        const { conversationId, agentLastSeenAt, unreadCount } = action.payload;
        const conversation = state.entities[conversationId];
        if (!conversation) {
          return;
        }
        conversation.unreadCount = unreadCount;
        conversation.agentLastSeenAt = agentLastSeenAt;
      })
      .addCase(conversationActions.translateMessage.fulfilled, (state, action) => {
        const { conversationId, messageId, targetLanguage, content } = action.payload;
        if (!content) {
          return;
        }
        const conversation = state.entities[conversationId];
        if (!conversation) {
          return;
        }
        const messageIndex = conversation.messages.findIndex(m => m.id === messageId);
        if (messageIndex !== -1) {
          const message = conversation.messages[messageIndex];
          const existing =
            message.contentAttributes ?? ({} as NonNullable<Message['contentAttributes']>);
          conversation.messages[messageIndex] = {
            ...message,
            contentAttributes: {
              ...existing,
              translations: {
                ...existing.translations,
                [targetLanguage]: content,
              },
            },
          };
        }
      });
  },
});

export const {
  clearAllConversations,
  updateConversation,
  addOrUpdateMessage,
  messageCreated,
  addConversation,
} = conversationSlice.actions;

export default conversationSlice.reducer;

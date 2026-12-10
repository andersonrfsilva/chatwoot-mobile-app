import { createDraftSafeSelector, createSelector } from '@reduxjs/toolkit';
import type { RootState } from '@/store';
import { conversationAdapter } from './conversationSlice';
import { FilterState } from '@/store/conversation/conversationFilterSlice';
import { CONVERSATION_PRIORITY_ORDER } from '@/constants';
import {
  EMPTY_MESSAGE_WINDOW,
  hasAnyLiveRequest,
  shouldApplyFilters,
} from '@/utils/conversationUtils';
import type { Conversation, Message } from '@/types';
import { MESSAGE_TYPES } from '@/constants';

export const selectConversationsState = (state: RootState) => state.conversations;

export const {
  selectAll: selectAllConversations,
  selectById: selectConversationById,
  selectIds: selectConversationIds,
} = conversationAdapter.getSelectors<RootState>(selectConversationsState);

export const selectConversationsLoading = createSelector(
  selectConversationsState,
  state => state.isLoadingConversations,
);

export const selectConversationError = createSelector(
  selectConversationsState,
  state => state.error,
);

export const selectConversationFetching = createSelector(
  selectConversationsState,
  state => state.isConversationFetching,
);

export const selectIsAllConversationsFetched = createSelector(
  selectConversationsState,
  state => state.isAllConversationsFetched,
);

export const selectMessageWindow = (state: RootState, conversationId: number) =>
  state.conversations.windows[conversationId] ?? EMPTY_MESSAGE_WINDOW;

export const selectIsAllMessagesFetched = (state: RootState, conversationId: number) =>
  selectMessageWindow(state, conversationId).olderExhausted;

// Whether all messages newer than the loaded set are fetched. False only after a search jump,
// which loads a window that may sit before the latest messages.
export const selectIsAllNewerMessagesFetched = (state: RootState, conversationId: number) =>
  selectMessageWindow(state, conversationId).newerExhausted;

export const selectIsLoadingMessages = (state: RootState, conversationId: number) =>
  hasAnyLiveRequest(state.conversations.windows[conversationId]);

// Newest by timestamp. On a tie the higher server id wins; with no comparable ids the
// message stored later wins, matching the previous behaviour for same-second messages.
const isNewerMessage = (candidate: Message, current: Message) => {
  if (candidate.createdAt !== current.createdAt) return candidate.createdAt > current.createdAt;
  if (typeof candidate.id === 'number' && typeof current.id === 'number') {
    return candidate.id >= current.id;
  }
  return true;
};

export const getFilteredConversations = createDraftSafeSelector(
  [
    selectAllConversations,
    (_, filters: FilterState) => filters,
    (_, __, userId: number | undefined) => userId,
  ],
  (conversations, filters, userId) => {
    const { assignee_type: assigneeType, sort_by: sortBy } = filters;
    let sortType = filters.sort_by; // Create mutable variable

    type SortComparator = {
      latest: (a: Conversation, b: Conversation) => number;
      sort_on_created_at: (a: Conversation, b: Conversation) => number;
      sort_on_priority: (a: Conversation, b: Conversation) => number;
    };

    const comparator: SortComparator = {
      latest: (a, b) => b.lastActivityAt - a.lastActivityAt,
      sort_on_created_at: (a, b) => a.createdAt - b.createdAt,
      sort_on_priority: (a, b) => {
        const priorityA = a.priority || 'low';
        const priorityB = b.priority || 'low';
        return CONVERSATION_PRIORITY_ORDER[priorityA] - CONVERSATION_PRIORITY_ORDER[priorityB];
      },
    };

    // Type guard to ensure sortBy is a valid key of comparator
    const isValidSortBy = (sort: string): sort is keyof SortComparator => {
      return sort in comparator;
    };

    if (!isValidSortBy(sortBy)) {
      // Default to 'latest' if invalid sortBy
      sortType = 'latest';
    }

    // Ids can outlive their record, so entries without one are dropped. Filtering comes first so
    // the sort only pays for the rows that stay visible; the filter result is a fresh array, so the
    // sort stays off the memoized input array.
    const matches = (conversation: Conversation) => {
      if (!shouldApplyFilters(conversation, filters)) return false;
      if (assigneeType === 'me') return conversation.meta?.assignee?.id === userId;
      if (assigneeType === 'unassigned') return !conversation.meta?.assignee;
      return true;
    };

    return conversations
      .filter(conversation => Boolean(conversation) && matches(conversation))
      .sort(comparator[sortType as keyof SortComparator]);
  },
);

const NO_MESSAGES: Message[] = [];

export const getMessagesByConversationId = createDraftSafeSelector(
  [
    (state: RootState, params: { conversationId: number }) =>
      selectConversationById(state, params.conversationId)?.messages,
  ],
  messages => {
    if (!messages) {
      return NO_MESSAGES;
    }
    // Newest first, and the first copy of an id wins.
    const seen = new Set<Message['id']>();
    return messages
      .slice()
      .sort((a, b) => a.createdAt - b.createdAt)
      .reverse()
      .filter(message => {
        if (seen.has(message.id)) return false;
        seen.add(message.id);
        return true;
      });
  },
);

export const getLastEmailInSelectedChat = createDraftSafeSelector(
  [
    (state: RootState, params: { conversationId: number }) =>
      selectConversationById(state, params.conversationId),
  ],
  conversation => {
    if (!conversation) {
      return undefined;
    }
    let lastEmail: Message | undefined;
    conversation.messages.forEach(message => {
      const { contentAttributes, messageType } = message;
      const isIncomingOrOutgoing =
        messageType === MESSAGE_TYPES.OUTGOING || messageType === MESSAGE_TYPES.INCOMING;
      if (!Boolean(contentAttributes?.email?.from) || !isIncomingOrOutgoing) return;
      if (!lastEmail || isNewerMessage(message, lastEmail)) lastEmail = message;
    });
    return lastEmail;
  },
);

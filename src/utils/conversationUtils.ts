import type { Conversation } from '@/types';
import type { Message } from '@/types';
import { groupBy } from 'lodash';
import { nanoid } from '@reduxjs/toolkit';

import type { FilterState } from '@/store/conversation/conversationFilterSlice';
import type {
  MessagePageKind,
  MessageWindow,
  MessagesPayload,
  PendingMessage,
} from '@/store/conversation/conversationTypes';
import { formatDate } from '@/utils/dateTimeUtils';

const filterByStatus = (chatStatus: string, filterStatus: string) =>
  filterStatus === 'all' ? true : chatStatus === filterStatus;

export const shouldApplyFilters = (conversation: Conversation, filters: FilterState) => {
  const { inbox_id: inboxId, status } = filters;
  const { status: chatStatus, inboxId: chatInboxId } = conversation;
  let shouldFilter = filterByStatus(chatStatus, status);
  const hasInboxFilter = inboxId && inboxId !== '0';
  if (hasInboxFilter) {
    const filterByInbox = Number(inboxId) === chatInboxId;
    shouldFilter = shouldFilter && filterByInbox;
  }

  return shouldFilter;
};

const getLastNonActivityMessage = (
  messageInStore: Message | null,
  messageFromAPI: Message | null,
): Message | null => {
  if (messageInStore && messageFromAPI) {
    return messageInStore.createdAt >= messageFromAPI.createdAt ? messageInStore : messageFromAPI;
  }
  return messageInStore || messageFromAPI;
};

export const filterDuplicateSourceMessages = (messages: Message[] = []): Message[] => {
  const messagesWithoutDuplicates: Message[] = [];
  messages.forEach(m1 => {
    if (m1.sourceId) {
      const index = messagesWithoutDuplicates.findIndex(m2 => m1.sourceId === m2.sourceId);
      if (index < 0) {
        messagesWithoutDuplicates.push(m1);
      }
    } else {
      messagesWithoutDuplicates.push(m1);
    }
  });
  return messagesWithoutDuplicates;
};

export const getLastMessage = (conversation: Conversation): Message | null => {
  // transformConversation normalises this, so the fallback only covers
  // conversations built outside that path.
  const messages = conversation.messages ?? [];
  const lastMessageIncludingActivity = messages[messages.length - 1];
  const nonActivityMessages = messages.filter(message => message.messageType !== 2);
  const lastNonActivityMessageInStore = nonActivityMessages[nonActivityMessages.length - 1];
  const lastNonActivityMessageFromAPI = conversation.lastNonActivityMessage;

  if (!lastNonActivityMessageInStore && !lastNonActivityMessageFromAPI) {
    return lastMessageIncludingActivity ?? null;
  }
  return getLastNonActivityMessage(lastNonActivityMessageInStore, lastNonActivityMessageFromAPI);
};

export const getReadMessages = (messages: Message[], agentLastSeenAt: number): Message[] => {
  return messages.filter(message => message.createdAt * 1000 <= agentLastSeenAt * 1000);
};

export const getUnreadMessages = (messages: Message[], agentLastSeenAt: number): Message[] => {
  return messages.filter(message => message.createdAt * 1000 > agentLastSeenAt * 1000);
};

type StoredMessage = PendingMessage | Message;

// A message that only exists in the app: its id is the client-generated echo id, not a server id.
export const isLocalAttempt = (message: StoredMessage) => typeof message.id === 'string';

// Matches a message by server id or echo id, whichever side carries which, so an optimistic row
// and its server copy are recognised as the same message in both directions.
export const findPendingMessageIndex = (
  conversation: Conversation,
  message: PendingMessage | Message,
) => {
  const { echoId } = message;
  return conversation.messages.findIndex(
    m => m.id === message.id || m.id === echoId || (echoId != null && m.echoId === echoId),
  );
};

/**
 * Upserts `incoming` into `held` in place using one index over the held messages, so a batch of k
 * messages costs O(n + k). Each incoming message is matched on server id, echo id or stored echo id.
 * When several held rows match, the earliest is kept and the rest are collapsed into it.
 * `resolve` returns the message to store over an existing match, or null to keep the existing one.
 * Inserted messages are appended, or moved in front of the held ones when `prepend` is set.
 */
export const mergeMessages = (
  held: Message[],
  incoming: StoredMessage[],
  resolve: (existing: Message, incoming: Message) => Message | null,
  prepend = false,
) => {
  const byId = new Map<unknown, number>();
  const byEcho = new Map<unknown, number>();
  const removed = new Set<number>();
  const index = (message: StoredMessage, at: number) => {
    byId.set(message.id, at);
    if (message.echoId != null) byEcho.set(message.echoId, at);
  };
  held.forEach((message, at) => {
    if (!byId.has(message.id)) byId.set(message.id, at);
    if (message.echoId != null && !byEcho.has(message.echoId)) byEcho.set(message.echoId, at);
  });
  const heldLength = held.length;
  const inserted: Message[] = [];
  let changed = false;

  incoming.forEach(raw => {
    const message = raw as Message;
    const matches = new Set<number>();
    const consider = (map: Map<unknown, number>, key: unknown) => {
      const at = key == null ? undefined : map.get(key);
      if (at !== undefined && !removed.has(at)) matches.add(at);
    };
    consider(byId, message.id);
    consider(byId, message.echoId);
    consider(byEcho, message.echoId);

    if (matches.size === 0) {
      held.push(message);
      index(message, held.length - 1);
      inserted.push(message);
      changed = true;
      return;
    }
    const [first, ...duplicates] = [...matches].sort((a, b) => a - b);
    duplicates.forEach(at => {
      removed.add(at);
      index(held[at], first);
    });
    const next = resolve(held[first], message);
    if (next) {
      held[first] = next;
      index(next, first);
      changed = true;
    }
    if (duplicates.length) changed = true;
  });

  if (removed.size) {
    let removedFromHeld = 0;
    [...removed]
      .sort((a, b) => b - a)
      .forEach(at => {
        held.splice(at, 1);
        if (at < heldLength) removedFromHeld += 1;
      });
    if (prepend && inserted.length) {
      held.unshift(...held.splice(heldLength - removedFromHeld));
    }
  } else if (prepend && inserted.length) {
    held.unshift(...held.splice(heldLength));
  }
  return { changed, inserted };
};

const messageKeys = (messages: StoredMessage[]) => {
  const keys = new Set<unknown>();
  messages.forEach(({ id, echoId }) => {
    keys.add(id);
    if (echoId != null) keys.add(echoId);
  });
  return keys;
};

const isCoveredBy = (keys: Set<unknown>, message: StoredMessage) =>
  keys.has(message.id) || (message.echoId != null && keys.has(message.echoId));

// Unsent rows are the agent's only retry copy, so they outlive any replacement of the loaded window.
export const keepLocalAttempts = (held: Message[], incoming: Message[]): Message[] => {
  const keys = messageKeys(incoming);
  return held.filter(message => isLocalAttempt(message) && !isCoveredBy(keys, message));
};

/**
 * Message list for a conversation after a snapshot (list item or detail) arrives.
 * A snapshot without messages leaves the held ones alone. A window snapshot replaces the loaded
 * history but keeps unsent attempts and anything newer than the snapshot, which arrived live after
 * the request started. Otherwise the snapshot is upserted into the held messages.
 */
export const reconcileSnapshotMessages = (
  held: Message[],
  incoming: Message[] | undefined,
  replaceWindow: boolean,
): Message[] => {
  if (!incoming?.length) return held;
  if (!replaceWindow) {
    const merged = held.slice();
    mergeMessages(merged, incoming, (_existing, next) => next);
    return merged;
  }
  const keys = messageKeys(incoming);
  const newestCreatedAt = Math.max(...incoming.map(message => message.createdAt));
  const newestId = Math.max(
    ...incoming.map(message => (typeof message.id === 'number' ? message.id : -Infinity)),
  );
  const kept = held.filter(
    message =>
      !isCoveredBy(keys, message) &&
      (isLocalAttempt(message) ||
        message.createdAt > newestCreatedAt ||
        (typeof message.id === 'number' && message.id > newestId)),
  );
  return [...incoming, ...kept];
};

export type SectionGroupMessages = {
  data: Message[];
  date: string;
};

export const getGroupedMessages = (messages: Message[]): SectionGroupMessages[] => {
  const conversationGroupedByDate = groupBy(Object.values(messages), (message: Message) =>
    formatDate(message.createdAt),
  );
  return Object.keys(conversationGroupedByDate).map(date => {
    const groupedMessages = conversationGroupedByDate[date].map(
      (message: Message, index: number) => {
        let shouldRenderAvatar = false;
        if (index === conversationGroupedByDate[date].length - 1) {
          shouldRenderAvatar = true;
        } else {
          const nextMessage = conversationGroupedByDate[date][index + 1];
          const currentSender = message.sender ? message.sender.name : '';
          const nextSender = nextMessage.sender ? nextMessage.sender.name : '';
          shouldRenderAvatar =
            currentSender !== nextSender || message.messageType !== nextMessage.messageType;
        }
        return { ...message, shouldRenderAvatar };
      },
    );

    return {
      data: groupedMessages,
      date,
    };
  });
};

export const extractConversationIdFromUrl = ({ url }: { url: string }) => {
  try {
    const conversationIdMatch = url.match(/\/conversations\/(\d+)/);
    const conversationId = conversationIdMatch ? parseInt(conversationIdMatch[1]) : null;
    return conversationId;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
  } catch (error) {
    return null;
  }
};

// The server returns up to this many rows for an ordinary history page.
export const MESSAGE_PAGE_SIZE = 20;

// Identifies this app run; persisted requests from an earlier run are not in flight any more.
const BOOT_ID = nanoid();

export const EMPTY_MESSAGE_WINDOW: MessageWindow = {
  id: 0,
  olderExhausted: false,
  newerExhausted: true,
  olderCursor: null,
  newerCursor: null,
  requests: {},
};

export const createMessageRequest = (kind: MessagePageKind, windowId: number) => ({
  kind,
  windowId,
  boot: BOOT_ID,
});

export const getPageKind = (arg: MessagesPayload): MessagePageKind => {
  if (arg.resetMessages) return 'reset';
  return arg.direction === 'newer' || arg.afterId != null ? 'newer' : 'older';
};

// The first load of a chat: no cursor at all, so it lands on the latest messages.
export const isInitialPage = (arg: MessagesPayload) =>
  getPageKind(arg) === 'older' && arg.direction == null && arg.beforeId == null;

export const hasLiveRequest = (window: MessageWindow | undefined, kind: MessagePageKind) =>
  !!window &&
  Object.values(window.requests).some(
    request => request.kind === kind && request.windowId === window.id && request.boot === BOOT_ID,
  );

export const hasAnyLiveRequest = (window: MessageWindow | undefined) =>
  !!window &&
  Object.values(window.requests).some(
    request => request.windowId === window.id && request.boot === BOOT_ID,
  );

// Lowest and highest server ids of a fetched page. Unsent rows carry client ids and never count.
export const getPageEdges = (messages: Message[]) => {
  let oldest: number | null = null;
  let newest: number | null = null;
  messages.forEach(({ id }) => {
    if (typeof id !== 'number') return;
    if (oldest === null || id < oldest) oldest = id;
    if (newest === null || id > newest) newest = id;
  });
  return { oldest, newest };
};

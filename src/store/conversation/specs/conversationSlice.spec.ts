import conversationReducer, {
  addConversation,
  addOrUpdateMessage,
  messageCreated,
  updateConversation,
} from '../conversationSlice';
import type { Message } from '@/types/Message';
import { conversation } from './conversationMockData';
import { conversationActions } from '../conversationActions';
import { updateContact } from '../../contact/contactSlice';
import type { Contact } from '@/types/Contact';
import { readGroupParticipants } from '@/screens/chat-screen/components/message-item/groupParticipants';

describe('conversation reducer', () => {
  it('ignores outdated conversation updates', () => {
    const initialConversation = {
      ...conversation,
      status: 'resolved' as const,
      updatedAt: 200,
    };

    const outdatedConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
    };

    let state = conversationReducer(undefined, addConversation(initialConversation));
    state = conversationReducer(state, updateConversation(outdatedConversation));

    expect(state.entities[conversation.id]?.status).toBe('resolved');
    expect(state.entities[conversation.id]?.updatedAt).toBe(200);
  });

  it('keeps resolved status while merging same-second updates after status toggle', () => {
    const initialConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
    };

    const staleConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
      labels: ['billing'],
      priority: 'high' as const,
    };

    let state = conversationReducer(undefined, addConversation(initialConversation));
    state = conversationReducer(
      state,
      conversationActions.toggleConversationStatus.fulfilled(
        {
          conversationId: conversation.id,
          currentStatus: 'resolved',
          snoozedUntil: null,
        },
        'request-id',
        {
          conversationId: conversation.id,
          payload: { status: 'resolved', snoozed_until: null },
        },
      ),
    );
    state = conversationReducer(state, updateConversation(staleConversation));

    expect(state.entities[conversation.id]?.status).toBe('resolved');
    expect(state.entities[conversation.id]?.updatedAt).toBe(100);
    expect(state.entities[conversation.id]?.localStatusUpdatedAt).toBe(100);
    expect(state.entities[conversation.id]?.labels).toEqual(['billing']);
    expect(state.entities[conversation.id]?.priority).toBe('high');
  });

  it('keeps the status guard after same-second server confirmation', () => {
    const initialConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
    };

    const serverConfirmation = {
      ...conversation,
      status: 'resolved' as const,
      updatedAt: 100,
      labels: ['confirmed'],
    };

    const staleConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
      labels: ['stale'],
    };

    let state = conversationReducer(undefined, addConversation(initialConversation));
    state = conversationReducer(
      state,
      conversationActions.toggleConversationStatus.fulfilled(
        {
          conversationId: conversation.id,
          currentStatus: 'resolved',
          snoozedUntil: null,
        },
        'request-id',
        {
          conversationId: conversation.id,
          payload: { status: 'resolved', snoozed_until: null },
        },
      ),
    );

    state = conversationReducer(state, updateConversation(serverConfirmation));

    expect(state.entities[conversation.id]?.status).toBe('resolved');
    expect(state.entities[conversation.id]?.localStatusUpdatedAt).toBe(100);
    expect(state.entities[conversation.id]?.localStatusPreviousStatus).toBe('open');
    expect(state.entities[conversation.id]?.labels).toEqual(['confirmed']);

    state = conversationReducer(state, updateConversation(staleConversation));

    expect(state.entities[conversation.id]?.status).toBe('resolved');
    expect(state.entities[conversation.id]?.localStatusUpdatedAt).toBe(100);
    expect(state.entities[conversation.id]?.localStatusPreviousStatus).toBe('open');
    expect(state.entities[conversation.id]?.labels).toEqual(['stale']);
  });

  it('accepts equal-timestamp status updates that are not stale pre-toggle echoes', () => {
    const initialConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
    };

    const serverConversation = {
      ...conversation,
      status: 'pending' as const,
      updatedAt: 100,
    };

    let state = conversationReducer(undefined, addConversation(initialConversation));
    state = conversationReducer(
      state,
      conversationActions.toggleConversationStatus.fulfilled(
        {
          conversationId: conversation.id,
          currentStatus: 'resolved',
          snoozedUntil: null,
        },
        'request-id',
        {
          conversationId: conversation.id,
          payload: { status: 'resolved', snoozed_until: null },
        },
      ),
    );

    state = conversationReducer(state, updateConversation(serverConversation));

    expect(state.entities[conversation.id]?.status).toBe('pending');
    expect(state.entities[conversation.id]?.updatedAt).toBe(100);
    expect(state.entities[conversation.id]?.localStatusUpdatedAt).toBe(100);
    expect(state.entities[conversation.id]?.localStatusPreviousStatus).toBe('open');
  });

  it('accepts newer server status updates after a local status toggle', () => {
    const initialConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
    };

    const newerConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 201,
    };

    let state = conversationReducer(undefined, addConversation(initialConversation));
    state = conversationReducer(
      state,
      conversationActions.toggleConversationStatus.fulfilled(
        {
          conversationId: conversation.id,
          currentStatus: 'resolved',
          snoozedUntil: null,
        },
        'request-id',
        {
          conversationId: conversation.id,
          payload: { status: 'resolved', snoozed_until: null },
        },
      ),
    );
    state = conversationReducer(state, updateConversation(newerConversation));

    expect(state.entities[conversation.id]?.status).toBe('open');
    expect(state.entities[conversation.id]?.updatedAt).toBe(201);
    expect(state.entities[conversation.id]?.localStatusUpdatedAt).toBeUndefined();
    expect(state.entities[conversation.id]?.localStatusPreviousStatus).toBeUndefined();
  });

  it('does not let client-clock local markers block server status updates', () => {
    const initialConversation = {
      ...conversation,
      status: 'resolved' as const,
      updatedAt: 100,
      localStatusUpdatedAt: Date.now(),
    };

    const serverConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 101,
    };

    let state = conversationReducer(undefined, addConversation(initialConversation));
    state = conversationReducer(state, updateConversation(serverConversation));

    expect(state.entities[conversation.id]?.status).toBe('open');
    expect(state.entities[conversation.id]?.updatedAt).toBe(101);
    expect(state.entities[conversation.id]?.localStatusUpdatedAt).toBeUndefined();
    expect(state.entities[conversation.id]?.localStatusPreviousStatus).toBeUndefined();
  });

  it('ignores outdated conversations from list fetches', () => {
    const initialConversation = {
      ...conversation,
      status: 'resolved' as const,
      updatedAt: 200,
    };

    const staleConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
    };

    let state = conversationReducer(undefined, addConversation(initialConversation));
    state = conversationReducer(
      state,
      conversationActions.fetchConversations.fulfilled(
        {
          conversations: [staleConversation],
          meta: {
            mineCount: 1,
            unassignedCount: 1,
            allCount: 1,
          },
        },
        'request-id',
        {
          status: 'open',
          assigneeType: 'all',
          page: 1,
          sortBy: 'latest',
        },
      ),
    );

    expect(state.entities[conversation.id]?.status).toBe('resolved');
    expect(state.entities[conversation.id]?.updatedAt).toBe(200);
  });
});

describe('fetchPreviousMessages first load', () => {
  const message = (id: number, content: string, contentType = 'text') =>
    ({ id, content, contentType, createdAt: id * 100 }) as unknown as Message;

  const load = (held: Message[], fetched: Message[]) => {
    let state = conversationReducer(
      undefined,
      addConversation({ ...conversation, messages: held }),
    );
    state = conversationReducer(
      state,
      conversationActions.fetchPreviousMessages.fulfilled(
        { messages: fetched, conversationId: conversation.id, meta: {} } as never,
        'request-id',
        { conversationId: conversation.id } as never,
      ),
    );
    return state.entities[conversation.id]?.messages ?? [];
  };

  it('prepends only unseen messages and keeps the held order', () => {
    const messages = load(
      [message(3, 'held three'), message(4, 'held four')],
      [message(1, 'one'), message(3, 'fetched three')],
    );

    expect(messages.map(m => m.id)).toEqual([1, 3, 4]);
    expect(messages[1].content).toBe('held three');
  });

  it('takes the fetched copy of a call message whose status moved on', () => {
    const messages = load(
      [message(5, 'ringing', 'voice_call')],
      [message(5, 'ended', 'voice_call')],
    );

    expect(messages.map(m => m.content)).toEqual(['ended']);
  });
});

describe('message recovery', () => {
  it('merges out-of-order messages without duplicating socket messages', () => {
    const message = (id: number) => ({ id, createdAt: id, contentType: 'text' }) as Message;
    let state = conversationReducer(
      undefined,
      addConversation({
        ...conversation,
        messages: [message(5), message(2)],
      }),
    );
    state = conversationReducer(
      state,
      conversationActions.recoverMessages.fulfilled(
        {
          conversationId: conversation.id,
          messages: [message(4), message(5), message(3)],
          meta: {},
        } as never,
        'request',
        { conversationId: conversation.id, afterId: 2 },
      ),
    );
    expect(state.entities[conversation.id]?.messages.map(item => item.id)).toEqual([5, 4, 3, 2]);
  });

  it('reconciles pending messages and updates voice calls', () => {
    const pending = { id: 'echo', createdAt: 2, contentType: 'text' } as unknown as Message;
    const call = { id: 4, createdAt: 4, contentType: 'voice_call', content: 'ringing' } as Message;
    let state = conversationReducer(
      undefined,
      addConversation({ ...conversation, messages: [pending, call] }),
    );
    state = conversationReducer(
      state,
      conversationActions.recoverMessages.fulfilled(
        {
          conversationId: conversation.id,
          messages: [
            { id: 5, echoId: 'echo', createdAt: 5, contentType: 'text' },
            { ...call, content: 'ended' },
          ],
          meta: {},
        } as never,
        'request',
        { conversationId: conversation.id, afterId: 1 },
      ),
    );
    expect(state.entities[conversation.id]?.messages.map(item => item.id)).toEqual([5, 4]);
    expect(state.entities[conversation.id]?.messages[1].content).toBe('ended');
  });

  it('does not inject recovery messages into a search window', () => {
    const held = { id: 3, createdAt: 3 } as Message;
    let state = conversationReducer(
      undefined,
      addConversation({ ...conversation, messages: [held] }),
    );
    state = conversationReducer(
      state,
      conversationActions.fetchPreviousMessages.pending('search', {
        conversationId: conversation.id,
        resetMessages: true,
      }),
    );
    state = conversationReducer(
      state,
      conversationActions.recoverMessages.fulfilled(
        { conversationId: conversation.id, messages: [{ id: 9, createdAt: 9 }], meta: {} } as never,
        'request',
        { conversationId: conversation.id, afterId: 3 },
      ),
    );
    expect(state.entities[conversation.id]?.messages).toEqual([held]);
  });
});

describe('message reconciliation', () => {
  const pending = {
    id: 'echo-1',
    echoId: 'echo-1',
    conversationId: conversation.id,
    createdAt: 10,
    messageType: 1,
    status: 'progress',
  } as unknown as Message;
  const server = {
    id: 100,
    echoId: 'echo-1',
    conversationId: conversation.id,
    createdAt: 10,
    messageType: 1,
    status: 'sent',
  } as unknown as Message;
  const failed = { ...pending, status: 'failed' } as unknown as Message;
  const withMessages = (messages: Message[], extra = {}) =>
    conversationReducer(
      undefined,
      addConversation({ ...conversation, ...extra, messages } as never),
    );
  const messagesOf = (state: ReturnType<typeof withMessages>) =>
    state.entities[conversation.id]?.messages ?? [];

  it('does not add a failed row beside a message the socket already confirmed', () => {
    let state = withMessages([pending]);
    state = conversationReducer(state, messageCreated(server));
    state = conversationReducer(state, addOrUpdateMessage(failed));

    expect(messagesOf(state).map(m => [m.id, m.status])).toEqual([[100, 'sent']]);
  });

  it('still marks an unconfirmed attempt as failed', () => {
    const state = conversationReducer(withMessages([pending]), addOrUpdateMessage(failed));

    expect(messagesOf(state).map(m => [m.id, m.status])).toEqual([['echo-1', 'failed']]);
  });

  it('does not let a late creation acknowledgment downgrade a delivery state', () => {
    let state = withMessages([pending]);
    state = conversationReducer(
      state,
      messageCreated({ ...server, status: 'delivered' } as unknown as Message),
    );
    state = conversationReducer(state, addOrUpdateMessage(server));

    expect(messagesOf(state).map(m => [m.id, m.status])).toEqual([[100, 'delivered']]);
  });

  it('collapses an optimistic row and a server row that both match', () => {
    let state = withMessages([server, pending]);
    state = conversationReducer(state, addOrUpdateMessage(server));

    expect(messagesOf(state).map(m => m.id)).toEqual([100]);
  });

  it('matches a stored server row by its echo id when a local write arrives', () => {
    const state = conversationReducer(withMessages([server]), addOrUpdateMessage(pending));

    expect(messagesOf(state)).toHaveLength(1);
  });

  it('keeps the unread count and timestamp on an optimistic send', () => {
    const state = conversationReducer(
      withMessages([], { unreadCount: 4, timestamp: 50 }),
      addOrUpdateMessage({ ...pending, createdAt: 60 }),
    );

    expect(state.entities[conversation.id]?.unreadCount).toBe(4);
    expect(state.entities[conversation.id]?.timestamp).toBe(60);
  });

  it('applies an explicit server unread count, including zero', () => {
    const update = { ...server, conversation: { unreadCount: 0 } } as unknown as Message;
    const state = conversationReducer(
      withMessages([server], { unreadCount: 4 }),
      addOrUpdateMessage(update),
    );

    expect(state.entities[conversation.id]?.unreadCount).toBe(0);
  });

  it('does not move the timestamp back or reopen replies for an old message update', () => {
    const old = { ...server, messageType: 0, createdAt: 5 } as unknown as Message;
    const state = conversationReducer(
      withMessages([old], { timestamp: 50, canReply: false }),
      addOrUpdateMessage(old),
    );

    expect(state.entities[conversation.id]?.timestamp).toBe(50);
    expect(state.entities[conversation.id]?.canReply).toBe(false);
  });

  it('applies message and last activity of a created message in one action', () => {
    const created = {
      ...server,
      messageType: 0,
      createdAt: 70,
      conversation: { lastActivityAt: 70, unreadCount: 2 },
    } as unknown as Message;
    const state = conversationReducer(
      withMessages([], { canReply: false, timestamp: 50 }),
      messageCreated(created),
    );
    const entity = state.entities[conversation.id];

    expect(entity?.lastActivityAt).toBe(70);
    expect(entity?.timestamp).toBe(70);
    expect(entity?.canReply).toBe(true);
    expect(entity?.unreadCount).toBe(2);
  });
});

describe('message recovery conversation state', () => {
  const recover = (messages: Message[], extra = {}) => {
    const state = conversationReducer(
      undefined,
      addConversation({ ...conversation, messages: [], ...extra } as never),
    );
    return conversationReducer(
      state,
      conversationActions.recoverMessages.fulfilled(
        { conversationId: conversation.id, messages, meta: {} } as never,
        'request',
        { conversationId: conversation.id, afterId: 1 },
      ),
    ).entities[conversation.id];
  };
  const incoming = (id: number, createdAt: number) =>
    ({ id, createdAt, messageType: 0, contentType: 'text' }) as unknown as Message;

  it('reopens replies and advances the timestamp for a missed inbound message', () => {
    const entity = recover([incoming(9, 90)], { canReply: false, timestamp: 50 });

    expect(entity?.canReply).toBe(true);
    expect(entity?.timestamp).toBe(90);
  });

  it('does not let an older recovered message override newer live state', () => {
    const entity = recover([incoming(9, 40)], { canReply: false, timestamp: 50 });

    expect(entity?.canReply).toBe(false);
    expect(entity?.timestamp).toBe(50);
  });

  it('merges a large recovery quickly', () => {
    const held = Array.from({ length: 5000 }, (_, i) => incoming(i + 1, i + 1));
    const missed = Array.from({ length: 2000 }, (_, i) => incoming(5001 + i, 5001 + i));
    const started = Date.now();
    const entity = recover([...held.slice(4000), ...missed], { messages: held });

    expect(entity?.messages).toHaveLength(7000);
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe('snapshots keep local and newer messages', () => {
  const unsent = {
    id: 'echo-9',
    echoId: 'echo-9',
    createdAt: 5,
    status: 'failed',
    contentType: 'text',
  } as unknown as Message;
  const msg = (id: number, createdAt: number) =>
    ({ id, createdAt, contentType: 'text' }) as unknown as Message;
  const stateWith = (messages: Message[]) =>
    conversationReducer(undefined, addConversation({ ...conversation, messages } as never));

  it('keeps an unsent message when a search jump replaces the window', () => {
    let state = stateWith([unsent, msg(1, 1)]);
    state = conversationReducer(
      state,
      conversationActions.fetchPreviousMessages.fulfilled(
        { messages: [msg(50, 50)], conversationId: conversation.id, meta: {} } as never,
        'request',
        { conversationId: conversation.id, resetMessages: true } as never,
      ),
    );

    expect(state.entities[conversation.id]?.messages.map(m => m.id)).toEqual([50, 'echo-9']);
  });

  it('keeps unsent and newer messages when a detail snapshot lands', () => {
    let state = stateWith([msg(30, 30), unsent, msg(2, 2)]);
    state = conversationReducer(
      state,
      conversationActions.fetchConversation.fulfilled(
        { conversation: { ...conversation, messages: [msg(10, 10), msg(20, 20)] } } as never,
        'request',
        conversation.id,
      ),
    );

    expect(state.entities[conversation.id]?.messages.map(m => m.id).sort()).toEqual(
      [10, 20, 30, 'echo-9'].sort(),
    );
  });

  it('keeps held messages when the snapshot carries none', () => {
    let state = stateWith([msg(2, 2)]);
    state = conversationReducer(
      state,
      conversationActions.fetchConversation.fulfilled(
        { conversation: { ...conversation, messages: [] } } as never,
        'request',
        conversation.id,
      ),
    );

    expect(state.entities[conversation.id]?.messages.map(m => m.id)).toEqual([2]);
  });

  it('keeps loaded history when a list snapshot lands', () => {
    let state = stateWith([unsent, msg(1, 1), msg(2, 2)]);
    state = conversationReducer(
      state,
      conversationActions.fetchConversations.fulfilled(
        {
          conversations: [{ ...conversation, messages: [msg(3, 3)] }],
          meta: { mineCount: 1, unassignedCount: 0, allCount: 1 },
        } as never,
        'request',
        { status: 'open', assigneeType: 'all', page: 1, sortBy: 'latest' } as never,
      ),
    );

    expect(state.entities[conversation.id]?.messages.map(m => m.id).sort()).toEqual(
      [1, 2, 3, 'echo-9'].sort(),
    );
  });
});

describe('contact updates and embedded group roster', () => {
  it('propagates a contact update to the conversation sender the picker reads', () => {
    const group = {
      ...conversation,
      meta: {
        ...conversation.meta,
        sender: { ...conversation.meta.sender, id: 77, customAttributes: {} },
      },
    };
    let state = conversationReducer(undefined, addConversation(group));
    state = conversationReducer(
      state,
      updateContact({
        id: 77,
        customAttributes: { gowaGroupParticipants: [{ phone: '5511999990000', name: 'Ana' }] },
      } as unknown as Contact),
    );
    expect(readGroupParticipants(state.entities[group.id]?.meta.sender.customAttributes)).toEqual([
      { phone: '5511999990000', name: 'Ana' },
    ]);
    expect(state.entities[group.id]?.meta.sender.name).toBe(group.meta.sender.name);
  });
});

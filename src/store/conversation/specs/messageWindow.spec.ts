import { configureStore } from '@reduxjs/toolkit';
import conversationReducer, { addConversation, messageCreated } from '../conversationSlice';
import { conversationActions } from '../conversationActions';
import { ConversationService } from '../conversationService';
import {
  selectIsAllMessagesFetched,
  selectIsAllNewerMessagesFetched,
  selectIsLoadingMessages,
} from '../conversationSelectors';
import { conversation } from './conversationMockData';
import type { Message } from '@/types';
import type { RootState } from '@/store';

jest.mock('@/services/voice/chatwootCalls', () => ({
  snapshotConversationCard: jest.fn(),
  pruneConversationCard: jest.fn(),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('../conversationService', () => ({
  ConversationService: { fetchPreviousMessages: jest.fn() },
}));

const fetchPage = ConversationService.fetchPreviousMessages as jest.Mock;

const msg = (id: number) => ({ id, createdAt: id, contentType: 'text' }) as unknown as Message;
const page = (conversationId: number, ids: number[]) => ({
  conversationId,
  messages: ids.map(msg),
  meta: {},
});
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const deferred = () => Promise.withResolvers<ReturnType<typeof page>>();

const createStore = (...ids: number[]) => {
  const store = configureStore({
    reducer: { conversations: conversationReducer },
    middleware: getDefault => getDefault({ serializableCheck: false, immutableCheck: false }),
  });
  ids.forEach(id => store.dispatch(addConversation({ ...conversation, id, messages: [] })));
  return store;
};
type Store = ReturnType<typeof createStore>;
const root = (store: Store) => store.getState() as unknown as RootState;
const idsOf = (store: Store, id: number) =>
  (store.getState().conversations.entities[id]?.messages ?? [])
    .map(m => m.id as number)
    .sort((a, b) => a - b);

beforeEach(() => fetchPage.mockReset());

describe('message window per conversation', () => {
  it('lets a slow page of one chat leave another chat loading state alone', async () => {
    const store = createStore(1, 2);
    const slow = deferred();
    fetchPage.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(page(2, [5]));

    const first = store.dispatch(conversationActions.fetchPreviousMessages({ conversationId: 1 }));
    await store.dispatch(conversationActions.fetchPreviousMessages({ conversationId: 2 }));

    expect(selectIsLoadingMessages(root(store), 1)).toBe(true);
    expect(selectIsLoadingMessages(root(store), 2)).toBe(false);
    // Chat 2's short page exhausted only chat 2's history.
    expect(selectIsAllMessagesFetched(root(store), 2)).toBe(true);
    expect(selectIsAllMessagesFetched(root(store), 1)).toBe(false);

    slow.resolve(page(1, range(1, 20)));
    await first;
    expect(selectIsLoadingMessages(root(store), 1)).toBe(false);
    expect(selectIsAllMessagesFetched(root(store), 1)).toBe(false);
  });

  it('starts one page when an edge callback fires twice before the next render', async () => {
    const store = createStore(1);
    fetchPage.mockResolvedValueOnce(page(1, range(21, 40)));
    await store.dispatch(
      conversationActions.fetchPreviousMessages({ conversationId: 1, beforeId: null }),
    );
    const next = deferred();
    fetchPage.mockReset().mockReturnValueOnce(next.promise);

    const a = store.dispatch(
      conversationActions.fetchPreviousMessages({ conversationId: 1, direction: 'older' }),
    );
    const b = store.dispatch(
      conversationActions.fetchPreviousMessages({ conversationId: 1, direction: 'older' }),
    );
    next.resolve(page(1, range(1, 20)));
    await Promise.all([a, b]);

    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage.mock.calls[0][0]).toMatchObject({ conversationId: 1, beforeId: 21 });
    expect(idsOf(store, 1)).toEqual(range(1, 40));
  });

  it('clears loading when the conversation is gone by the time its page lands', async () => {
    const store = createStore();
    fetchPage.mockResolvedValueOnce(page(9, [1]));

    await store.dispatch(conversationActions.fetchPreviousMessages({ conversationId: 9 }));

    expect(selectIsLoadingMessages(root(store), 9)).toBe(false);
  });

  it('pages newer history from the last server page, not from a live message', async () => {
    const store = createStore(1);
    fetchPage.mockResolvedValueOnce(page(1, range(1, 5)));
    await store.dispatch(
      conversationActions.fetchPreviousMessages({
        conversationId: 1,
        beforeId: 6,
        resetMessages: true,
      }),
    );
    store.dispatch(messageCreated({ ...msg(900), conversationId: 1 } as Message));
    store.dispatch(
      messageCreated({ ...msg(901), id: 'echo-1', echoId: 'echo-1', conversationId: 1 } as never),
    );
    fetchPage.mockResolvedValueOnce(page(1, range(6, 25)));

    await store.dispatch(
      conversationActions.fetchPreviousMessages({ conversationId: 1, direction: 'newer' }),
    );

    expect(fetchPage.mock.calls[1][0]).toMatchObject({ conversationId: 1, afterId: 5 });
    expect(selectIsAllNewerMessagesFetched(root(store), 1)).toBe(false);
    expect(idsOf(store, 1)).toContain(900);
  });

  it('ignores a page requested before a search jump replaced the window', async () => {
    const store = createStore(1);
    const stale = deferred();
    fetchPage.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(page(1, range(41, 45)));
    store.dispatch(
      conversationActions.fetchPreviousMessages({ conversationId: 1, beforeId: null }),
    );
    await store.dispatch(
      conversationActions.fetchPreviousMessages({
        conversationId: 1,
        beforeId: 46,
        resetMessages: true,
      }),
    );

    stale.resolve(page(1, range(1, 20)));
    await Promise.resolve();
    await Promise.resolve();

    expect(idsOf(store, 1)).toEqual(range(41, 45));
    expect(selectIsAllNewerMessagesFetched(root(store), 1)).toBe(false);
    expect(selectIsLoadingMessages(root(store), 1)).toBe(false);
  });
});

describe('recoverMessages window ownership', () => {
  it('rejects instead of acknowledging rows it cannot merge into a replaced window', async () => {
    const store = createStore(1);
    const recovery = deferred();
    fetchPage.mockReturnValueOnce(recovery.promise).mockResolvedValueOnce(page(1, [50]));
    const request = store.dispatch(
      conversationActions.recoverMessages({ conversationId: 1, afterId: 10 }),
    );
    await store.dispatch(
      conversationActions.fetchPreviousMessages({
        conversationId: 1,
        beforeId: 51,
        resetMessages: true,
      }),
    );

    recovery.resolve(page(1, [11, 12]));
    const result = await request;

    expect(conversationActions.recoverMessages.fulfilled.match(result)).toBe(false);
    expect(idsOf(store, 1)).toEqual([50]);
  });

  it('merges and acknowledges recovered rows in the window it started in', async () => {
    const store = createStore(1);
    fetchPage.mockResolvedValueOnce(page(1, [11, 12]));

    const result = await store.dispatch(
      conversationActions.recoverMessages({ conversationId: 1, afterId: 10 }),
    );

    expect(conversationActions.recoverMessages.fulfilled.match(result)).toBe(true);
    expect(idsOf(store, 1)).toEqual([11, 12]);
  });
});

import reducer, {
  selectContactConversationsByContactId,
  selectHasFailedContactConversations,
  selectHasLoadedContactConversations,
} from '../contactConversationSlice';
import { contactConversationActions } from '../contactConversationActions';
import type { RootState } from '@/store';
import type { Conversation } from '@/types';

const { getContactConversations } = contactConversationActions;

const conversation = (id: number) => ({ id }) as Conversation;
const rootState = (records: Record<number, Conversation[]>, failed: Record<number, boolean> = {}) =>
  ({ contactConversations: { records, failed } }) as unknown as RootState;

describe('contactConversation reducer', () => {
  it('stores the fetched conversations for the contact', () => {
    const state = reducer(
      undefined,
      getContactConversations.fulfilled(
        { contactId: 7, conversations: [conversation(1), conversation(2)] },
        'request',
        { contactId: 7 },
      ),
    );
    expect(state.records[7]).toEqual([conversation(1), conversation(2)]);
  });

  it('flags a failed first fetch without recording an empty history', () => {
    const state = reducer(
      undefined,
      getContactConversations.rejected(null, 'request', { contactId: 7 }, 'offline'),
    );
    expect(state.records[7]).toBeUndefined();
    expect(state.failed[7]).toBe(true);
  });

  it('keeps the cached conversations when a later fetch fails', () => {
    const state = reducer(
      { records: { 7: [conversation(1)] }, failed: {} },
      getContactConversations.rejected(null, 'request', { contactId: 7 }, 'offline'),
    );
    expect(state.records[7]).toEqual([conversation(1)]);
    expect(state.failed[7]).toBe(true);
  });

  it('clears the failure when a retry starts and when it succeeds', () => {
    const failed = { records: {}, failed: { 7: true } };
    const retrying = reducer(failed, getContactConversations.pending('request', { contactId: 7 }));
    expect(retrying.failed[7]).toBeUndefined();
    const done = reducer(
      failed,
      getContactConversations.fulfilled({ contactId: 7, conversations: [] }, 'request', {
        contactId: 7,
      }),
    );
    expect(done.failed[7]).toBeUndefined();
    expect(done.records[7]).toEqual([]);
  });

  it('handles state persisted before the failure map existed', () => {
    const legacy = { records: { 7: [conversation(1)] } } as unknown as Parameters<
      typeof reducer
    >[0];
    const retrying = reducer(legacy, getContactConversations.pending('request', { contactId: 7 }));
    expect(retrying.failed).toEqual({});
    const failed = reducer(
      legacy,
      getContactConversations.rejected(null, 'request', { contactId: 7 }, 'offline'),
    );
    expect(failed.failed[7]).toBe(true);
    expect(
      selectHasFailedContactConversations(7)({
        contactConversations: legacy,
      } as unknown as RootState),
    ).toBe(false);
  });
});

describe('contactConversation selectors', () => {
  it('reports an unfetched contact as not loaded with no conversations', () => {
    const state = rootState({});
    expect(selectHasLoadedContactConversations(7)(state)).toBe(false);
    expect(selectContactConversationsByContactId(7)(state)).toEqual([]);
  });

  it('reports a fetched contact as loaded, even with no conversations', () => {
    const state = rootState({ 7: [] });
    expect(selectHasLoadedContactConversations(7)(state)).toBe(true);
  });

  it('reports a failed fetch', () => {
    expect(selectHasFailedContactConversations(7)(rootState({}, { 7: true }))).toBe(true);
    expect(selectHasFailedContactConversations(7)(rootState({}))).toBe(false);
  });
});

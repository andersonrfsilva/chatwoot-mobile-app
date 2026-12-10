import reducer, {
  selectIsConversationSelected,
  toggleSelection,
} from '@/store/conversation/conversationSelectedSlice';
import type { RootState } from '@/store';
import type { Conversation } from '@/types';

const rootState = (selectedConversation: ReturnType<typeof reducer>) =>
  ({ selectedConversation }) as unknown as RootState;

describe('row bulk-selection predicate', () => {
  it('only changes for the toggled conversation, so other rows keep their value', () => {
    const before = reducer(undefined, { type: 'init' });
    const after = reducer(before, toggleSelection({ conversation: { id: 2 } as Conversation }));

    expect(selectIsConversationSelected(rootState(before), 1)).toBe(false);
    expect(selectIsConversationSelected(rootState(after), 1)).toBe(false);
    expect(selectIsConversationSelected(rootState(before), 2)).toBe(false);
    expect(selectIsConversationSelected(rootState(after), 2)).toBe(true);
  });
});

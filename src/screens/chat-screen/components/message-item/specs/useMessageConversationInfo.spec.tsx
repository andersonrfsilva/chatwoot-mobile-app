import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { useMessageConversationInfo } from '../useMessageConversationInfo';

type Conv = { id: number; channel: string; inboxId: number; canReply: boolean; messages: number[] };

const mockInitial = () => ({
  conversations: {
    ids: [1],
    entities: {
      1: {
        id: 1,
        channel: 'Channel::Whatsapp',
        inboxId: 7,
        canReply: true,
        messages: [] as number[],
      },
    },
  },
});
let mockState = mockInitial();
const mockListeners = new Set<() => void>();

// Same snapshot semantics as react-redux's useSelector, without its ESM build.
jest.mock('@/hooks', () => {
  const { useSyncExternalStore: mockUse } = jest.requireActual('react');
  return {
    useAppSelector: (selector: (state: unknown) => unknown) =>
      mockUse(
        (listener: () => void) => {
          mockListeners.add(listener);
          return () => mockListeners.delete(listener);
        },
        () => selector(mockState),
      ),
  };
});

const patch = (changes: Partial<Conv>) => {
  act(() => {
    mockState = {
      conversations: {
        ...mockState.conversations,
        entities: { 1: { ...mockState.conversations.entities[1], ...changes } },
      },
    };
    mockListeners.forEach(listener => listener());
  });
};

const setup = () => {
  mockState = mockInitial();
  const renders = jest.fn();
  const Probe = () => {
    renders(useMessageConversationInfo(1));
    return null;
  };
  act(() => {
    TestRenderer.create(<Probe />);
  });
  return renders;
};

test('exposes channel, inbox and reply permission', () => {
  const renders = setup();
  expect(renders).toHaveBeenLastCalledWith({
    channel: 'Channel::Whatsapp',
    inboxId: 7,
    canReply: true,
    isGroup: false,
  });
});

test('a new message in the conversation does not rerender the row', () => {
  const renders = setup();
  const before = renders.mock.calls.length;
  patch({ messages: [1, 2, 3] });
  expect(renders.mock.calls.length).toBe(before);
});

test('a reply-permission change still rerenders the row', () => {
  const renders = setup();
  patch({ canReply: false });
  expect(renders).toHaveBeenLastCalledWith(expect.objectContaining({ canReply: false }));
});

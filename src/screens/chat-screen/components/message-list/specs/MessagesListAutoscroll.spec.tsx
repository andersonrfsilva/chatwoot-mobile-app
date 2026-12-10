import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { MESSAGE_TYPES } from '@/constants';
import { Message } from '@/types';
import { MessagesList } from '../MessagesList';

const mockScrollToOffset = jest.fn();
let mockListProps: { onScroll: (event: { contentOffset: { y: number } }) => void };

jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: {
      View,
      createAnimatedComponent: (Component: React.ComponentType) => Component,
    },
    interpolate: () => 0,
    useAnimatedScrollHandler: (handlers: { onScroll: unknown }) => handlers.onScroll,
    useAnimatedStyle: () => ({}),
    useSharedValue: (value: unknown) => ({ value }),
    withSpring: (value: unknown) => value,
    withTiming: (value: unknown) => value,
  };
});
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));
jest.mock('@shopify/flash-list', () => ({
  FlashList: (props: typeof mockListProps) => {
    mockListProps = props;
    return null;
  },
}));
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
jest.mock('@/utils', () => ({
  useAppKeyboardAnimation: () => ({ progress: { value: 0 }, height: { value: 0 } }),
}));
jest.mock('@/context', () => ({
  useRefsContext: () => ({ messageListRef: { current: { scrollToOffset: mockScrollToOffset } } }),
}));
jest.mock('../../../SlaPillVisibility', () => ({ useSlaPillVisibility: () => null }));
jest.mock('../../message-item/Message', () => ({ MessageComponent: () => null }));

const message = (id: number, messageType = MESSAGE_TYPES.INCOMING, senderId = 2) =>
  ({ id, messageType, sender: { id: senderId } }) as unknown as Message;

const renderList = (messages: Message[]) => {
  const props = {
    isFlashListReady: true,
    setFlashListReady: jest.fn(),
    onEndReached: jest.fn(),
    onStartReached: jest.fn(),
    isEmailInbox: false,
    currentUserId: 1,
  };
  let view: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(<MessagesList {...props} messages={messages} />);
  });
  return (next: Message[]) => act(() => view.update(<MessagesList {...props} messages={next} />));
};

describe('MessagesList autoscroll', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((callback: FrameRequestCallback) => {
        callback(0);
        return 0;
      });
  });

  afterEach(() => jest.restoreAllMocks());

  it('follows an incoming message while the user is at the newest edge', () => {
    const rerender = renderList([message(1)]);
    rerender([message(2), message(1)]);
    expect(mockScrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: true });
  });

  it('keeps the position while the user reads older messages', () => {
    const rerender = renderList([message(1)]);
    act(() => mockListProps.onScroll({ contentOffset: { y: 500 } }));
    rerender([message(2), message(1)]);
    expect(mockScrollToOffset).not.toHaveBeenCalled();
  });

  it('follows the current agent outgoing message from older history', () => {
    const rerender = renderList([message(1)]);
    act(() => mockListProps.onScroll({ contentOffset: { y: 500 } }));
    rerender([message(2, MESSAGE_TYPES.OUTGOING, 1), message(1)]);
    expect(mockScrollToOffset).toHaveBeenCalledTimes(1);
  });
});

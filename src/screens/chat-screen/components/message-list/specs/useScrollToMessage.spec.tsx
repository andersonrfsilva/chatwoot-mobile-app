import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import type { Message } from '@/types';
import { useScrollToMessage } from '../useScrollToMessage';

type Result = ReturnType<typeof useScrollToMessage>;
const message = (id: number) => ({ id, createdAt: id }) as unknown as Message;

let result: Result;
const Harness = ({
  messageId,
  listRef,
  messages = [message(1), message(2)],
}: {
  messageId: number;
  listRef: { current: unknown };
  messages?: Message[];
}) => {
  result = useScrollToMessage({
    messageId,
    clearScrollToMessageId: jest.fn(),
    messages,
    messageListRef: listRef as never,
    isFlashListReady: true,
    isLoadingMessages: false,
  });
  return null;
};

const frames = () => act(() => jest.advanceTimersByTime(50));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('useScrollToMessage search target', () => {
  it('does not reveal or highlight the old target after the target changed', () => {
    const scrollToItem = jest.fn();
    const listRef = { current: { scrollToItem } };
    let view!: TestRenderer.ReactTestRenderer;
    act(() => {
      view = TestRenderer.create(<Harness messageId={1} listRef={listRef} />);
    });
    expect(scrollToItem).toHaveBeenCalledTimes(1);

    // The target changes before the queued reveal of target 1 runs.
    const messages = [message(1), message(2), message(3)];
    act(() => view.update(<Harness messageId={3} listRef={listRef} messages={messages} />));
    expect(result.isListVisible).toBe(false);
    frames();

    expect(result.highlightedMessageId).toBe(3);
    expect(scrollToItem).toHaveBeenLastCalledWith(expect.objectContaining({ item: message(3) }));
  });

  it('keeps trying to position when the list ref is not mounted yet', () => {
    const scrollToItem = jest.fn();
    const listRef: { current: unknown } = { current: null };
    act(() => {
      TestRenderer.create(<Harness messageId={1} listRef={listRef} />);
    });
    frames();
    expect(result.isListVisible).toBe(false);

    listRef.current = { scrollToItem };
    frames();
    frames();

    expect(scrollToItem).toHaveBeenCalledWith(expect.objectContaining({ item: message(1) }));
    expect(result.isListVisible).toBe(true);
    expect(result.highlightedMessageId).toBe(1);
  });

  it('retries when scrolling to the item throws', () => {
    const scrollToItem = jest
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('not laid out');
      })
      .mockImplementation(() => undefined);
    const listRef = { current: { scrollToItem } };
    act(() => {
      TestRenderer.create(<Harness messageId={2} listRef={listRef} />);
    });
    frames();
    frames();

    expect(scrollToItem).toHaveBeenCalledTimes(2);
    expect(result.highlightedMessageId).toBe(2);
  });
});

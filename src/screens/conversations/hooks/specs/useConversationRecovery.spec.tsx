import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { useConversationRecovery } from '../useConversationRecovery';

const mockListeners = new Set<() => void>();
jest.mock('@/utils/actionCable', () => ({
  __esModule: true,
  default: {
    subscribeToReconnect: (listener: () => void) => {
      mockListeners.add(listener);
      return () => mockListeners.delete(listener);
    },
  },
}));

type Deferred = {
  request: Promise<{ meta: { requestStatus: string } }> & { abort: () => void };
  settle: (status: string) => void;
};
const deferred = (): Deferred => {
  let settle!: (status: string) => void;
  const promise = new Promise<{ meta: { requestStatus: string } }>(resolve => {
    settle = status => resolve({ meta: { requestStatus: status } });
  });
  const request = Object.assign(promise, { abort: jest.fn(() => settle('rejected')) });
  return { request, settle };
};

const flush = () => act(async () => {});

const Harness = ({
  isFocused,
  start,
}: {
  isFocused: boolean;
  start: () => Deferred['request'];
}) => {
  useConversationRecovery({ isFocused, scopeKey: 'a', start });
  return null;
};

const mount = (start: () => Deferred['request'], isFocused = true) => {
  let view!: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(<Harness isFocused={isFocused} start={start} />);
  });
  return view;
};
const signal = () => act(() => mockListeners.forEach(listener => listener()));

describe('useConversationRecovery', () => {
  beforeEach(() => mockListeners.clear());

  it('runs once more when a second reconnect arrives while recovery is in flight', async () => {
    const requests: Deferred[] = [];
    const start = jest.fn(() => {
      const next = deferred();
      requests.push(next);
      return next.request;
    });
    mount(start);

    signal();
    expect(start).toHaveBeenCalledTimes(1);
    signal();
    expect(start).toHaveBeenCalledTimes(1);

    requests[0].settle('fulfilled');
    await flush();
    expect(start).toHaveBeenCalledTimes(2);

    requests[1].settle('fulfilled');
    await flush();
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('refreshes again on focus when blur aborted the recovery in flight', async () => {
    const requests: Deferred[] = [];
    const start = jest.fn(() => {
      const next = deferred();
      requests.push(next);
      return next.request;
    });
    const view = mount(start);
    signal();
    expect(start).toHaveBeenCalledTimes(1);

    act(() => view.update(<Harness isFocused={false} start={start} />));
    expect(requests[0].request.abort).toHaveBeenCalled();
    await flush();
    expect(start).toHaveBeenCalledTimes(1);

    act(() => view.update(<Harness isFocused start={start} />));
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('does not retry on its own after a failed refresh', async () => {
    const requests: Deferred[] = [];
    const start = jest.fn(() => {
      const next = deferred();
      requests.push(next);
      return next.request;
    });
    mount(start);
    signal();
    requests[0].settle('rejected');
    await flush();
    expect(start).toHaveBeenCalledTimes(1);
  });
});

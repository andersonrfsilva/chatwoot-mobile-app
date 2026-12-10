import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { useAppDispatch } from '@/hooks';
import { togglePrivateMessage } from '@/store/conversation/sendMessageSlice';
import { useReplyAvailabilityMode } from '../useReplyAvailabilityMode';

jest.mock('@/hooks', () => ({ useAppDispatch: jest.fn() }));

const Probe = ({ canSendReply, opensOnCall }: { canSendReply: boolean; opensOnCall?: boolean }) => {
  useReplyAvailabilityMode(canSendReply, opensOnCall, jest.fn());
  return null;
};

const privateFlags = (dispatch: jest.Mock) =>
  dispatch.mock.calls
    .map(([action]) => action)
    .filter(action => action.type === togglePrivateMessage.type)
    .map(action => action.payload);

describe('useReplyAvailabilityMode', () => {
  const dispatch = jest.fn();

  beforeEach(() => {
    dispatch.mockClear();
    (useAppDispatch as jest.Mock).mockReturnValue(dispatch);
  });

  it('keeps a private note when an incoming message reopens the reply window', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<Probe canSendReply={false} opensOnCall={false} />);
    });
    expect(privateFlags(dispatch)).toEqual([true]);

    act(() => renderer.update(<Probe canSendReply opensOnCall={false} />));
    expect(privateFlags(dispatch)).toEqual([true]);
  });

  it('keeps the mode chosen by the agent when the window reopens again later', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<Probe canSendReply opensOnCall={false} />);
    });
    expect(privateFlags(dispatch)).toEqual([false]);

    act(() => renderer.update(<Probe canSendReply={false} opensOnCall={false} />));
    act(() => renderer.update(<Probe canSendReply opensOnCall={false} />));
    expect(privateFlags(dispatch)).toEqual([false, true]);
  });

  it('defaults to a note once the last message is known to be a voice call', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<Probe canSendReply />);
    });
    act(() => renderer.update(<Probe canSendReply opensOnCall />));
    act(() => renderer.update(<Probe canSendReply opensOnCall />));
    expect(privateFlags(dispatch)).toEqual([false, true]);
  });
});

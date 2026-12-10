import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { useConversationPaging } from '../useConversationPaging';

let mockApi!: ReturnType<typeof useConversationPaging>;
const Harness = ({ fetchPage }: { fetchPage: (page: number) => Promise<boolean> }) => {
  mockApi = useConversationPaging(fetchPage);
  return null;
};
const mount = (fetchPage: (page: number) => Promise<boolean>) =>
  act(() => {
    TestRenderer.create(<Harness fetchPage={fetchPage} />);
  });

describe('useConversationPaging', () => {
  it('retries the same page after a failure instead of advancing', async () => {
    const fetchPage = jest.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    mount(fetchPage);
    await act(() => mockApi.loadMore());
    await act(() => mockApi.loadMore());
    await act(() => mockApi.loadMore());
    expect(fetchPage.mock.calls.map(call => call[0])).toEqual([2, 2, 3]);
  });

  it('does not request the same page twice for back-to-back end-reached events', async () => {
    let resolve!: (ok: boolean) => void;
    const fetchPage = jest.fn((_page: number) => new Promise<boolean>(r => (resolve = r)));
    mount(fetchPage);
    act(() => {
      mockApi.loadMore();
      mockApi.loadMore();
    });
    expect(fetchPage).toHaveBeenCalledTimes(1);
    await act(async () => resolve(true));
  });

  it('ignores a page that resolves after the list was reset', async () => {
    let resolve!: (ok: boolean) => void;
    const fetchPage = jest.fn((_page: number) => new Promise<boolean>(r => (resolve = r)));
    mount(fetchPage);
    act(() => {
      mockApi.loadMore();
    });
    act(() => mockApi.reset());
    await act(async () => resolve(true));
    fetchPage.mockResolvedValue(true);
    await act(() => mockApi.loadMore());
    expect(fetchPage.mock.calls.map(call => call[0])).toEqual([2, 2]);
  });
});

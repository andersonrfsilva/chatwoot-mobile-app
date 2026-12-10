import { configureStore } from '@reduxjs/toolkit';
import reducer, {
  removeNotification,
  resetNotifications,
  updateNotification,
} from '../notificationSlice';
import { notificationActions } from '../notificationAction';
import { NotificationService } from '../notificationService';
import { updateBadgeCount } from '@/utils/pushUtils';
import type { RootState } from '@/store';
import type { Notification } from '@/types/Notification';

jest.mock('@/utils/pushUtils', () => ({ updateBadgeCount: jest.fn() }));

const item = (id: number, createdAt = 1000 - id, readAt?: string) =>
  ({ id, createdAt, readAt }) as Notification;
const page = (n: string, payload: Notification[], count = 40, unreadCount = 5) => ({
  payload,
  meta: { currentPage: n, unreadCount, count },
});
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => item(from + i));
const arg = { page: 1, sort_order: 'desc' as const };
const reconcileArg = { ...arg, reconcile: true };

function fetched(
  state: ReturnType<typeof reducer> | undefined,
  id: string,
  a: typeof arg,
  r: ReturnType<typeof page>,
) {
  const pending = reducer(state, notificationActions.fetchNotifications.pending(id, a));
  return reducer(pending, notificationActions.fetchNotifications.fulfilled(r, id, a));
}

beforeEach(() => jest.clearAllMocks());

describe('fetch coordination (CORRECTNESS-02/07)', () => {
  const makeStore = () =>
    configureStore({
      reducer: { notifications: reducer },
      middleware: gdm => gdm({ serializableCheck: false, immutableCheck: false }),
    });
  type Resolve = (value: ReturnType<typeof page>) => void;

  test('refresh and out-of-order pages cannot replace a request in flight', async () => {
    const resolvers: Resolve[] = [];
    const get = jest
      .spyOn(NotificationService, 'getNotifications')
      .mockImplementation(() => new Promise(resolve => resolvers.push(resolve as Resolve)));
    const store = makeStore();
    const first = store.dispatch(
      notificationActions.fetchNotifications(arg) as never,
    ) as Promise<unknown>;
    resolvers[0](page('1', range(1, 15)));
    await first;
    expect(store.getState().notifications.currentPage).toBe('1');

    const more = store.dispatch(
      notificationActions.fetchNotifications({ ...arg, page: 2 }) as never,
    ) as Promise<unknown>;
    // refresh and a skipped page are dropped while page 2 is in flight
    await store.dispatch(notificationActions.fetchNotifications(reconcileArg) as never);
    await store.dispatch(notificationActions.fetchNotifications({ ...arg, page: 3 }) as never);
    expect(get).toHaveBeenCalledTimes(2);
    resolvers[1](page('2', range(16, 20)));
    await more;
    expect(store.getState().notifications.ids).toHaveLength(20);
    expect(store.getState().notifications.currentPage).toBe('2');
    get.mockRestore();
  });

  test('a failed load-more does not advance the page', async () => {
    const get = jest.spyOn(NotificationService, 'getNotifications');
    get.mockResolvedValueOnce(page('1', range(1, 15)) as never);
    const store = makeStore();
    await store.dispatch(notificationActions.fetchNotifications(arg) as never);
    get.mockRejectedValueOnce(new Error('offline'));
    await store.dispatch(notificationActions.fetchNotifications({ ...arg, page: 2 }) as never);
    expect(store.getState().notifications.currentPage).toBe('1');
    get.mockResolvedValueOnce(page('2', range(16, 20)) as never);
    await store.dispatch(notificationActions.fetchNotifications({ ...arg, page: 2 }) as never);
    expect(store.getState().notifications.ids).toHaveLength(20);
    get.mockRestore();
  });

  test('a full 15-row page is not the end of the list; a short one is; reset re-arms it', () => {
    let state = fetched(undefined, 'a', arg, page('1', range(1, 15)));
    expect(state.uiFlags.isAllNotificationsFetched).toBe(false);
    state = fetched(state, 'b', { ...arg, page: 2 }, page('2', range(16, 18)));
    expect(state.uiFlags.isAllNotificationsFetched).toBe(true);
    state = reducer(state, resetNotifications());
    expect(state.uiFlags.isAllNotificationsFetched).toBe(false);
  });
});

describe('failed fetch (CORRECTNESS-03)', () => {
  test('keeps rows, records the error and makes no read-state claim', () => {
    let state = fetched(undefined, 'a', arg, page('1', range(1, 3), 3));
    state = reducer(state, notificationActions.fetchNotifications.pending('b', arg));
    state = reducer(
      state,
      notificationActions.fetchNotifications.rejected(new Error('x'), 'b', arg, 'boom'),
    );
    expect(state.ids).toHaveLength(3);
    expect(state.error).toBe('boom');
    expect(state.uiFlags.isAllNotificationsRead).toBe(false);
  });
});

describe('reconciliation removes proven-gone rows (CORRECTNESS-04)', () => {
  test('an empty result clears every row', () => {
    let state = fetched(undefined, 'a', arg, page('1', range(1, 3), 3));
    state = fetched(state, 'b', reconcileArg, page('1', [], 0));
    expect(state.ids).toEqual([]);
    expect(state.totalCount).toBe(0);
  });

  test('a short complete page removes rows it does not list', () => {
    let state = fetched(undefined, 'a', arg, page('1', range(1, 3), 3));
    state = fetched(state, 'b', reconcileArg, page('1', [item(1), item(3)], 2));
    expect([...state.ids].sort()).toEqual([1, 3]);
  });

  test('a full page only proves rows newer than its oldest entry, never older pages', () => {
    // desc: createdAt = 1000 - id, so page 1 holds ids 1..15 and page 2 holds 16..20
    let state = fetched(undefined, 'a', arg, page('1', range(1, 15)));
    state = fetched(state, 'b', { ...arg, page: 2 }, page('2', range(16, 20)));
    const gone = 7;
    state = fetched(
      state,
      'c',
      reconcileArg,
      page(
        '1',
        range(1, 15)
          .filter(n => n.id !== gone)
          .concat(item(21, 984)),
      ),
    );
    expect(state.entities[gone]).toBeUndefined();
    expect(state.entities[16]).toBeDefined();
    expect(state.entities[20]).toBeDefined();
  });

  test('a row changed after the request started is not removed by it', () => {
    let state = fetched(undefined, 'a', arg, page('1', range(1, 3), 3));
    state = reducer(state, notificationActions.fetchNotifications.pending('b', reconcileArg));
    state = reducer(
      state,
      updateNotification({
        accountId: 1,
        count: 3,
        unreadCount: 3,
        notification: item(2),
      }),
    );
    state = reducer(
      state,
      notificationActions.fetchNotifications.fulfilled(page('1', [item(1)], 1), 'b', reconcileArg),
    );
    expect([...state.ids].sort()).toEqual([1, 2]);
  });
});

describe('counts stay authoritative (CORRECTNESS-05)', () => {
  const removed = (id: number, unreadCount: number, count: number) =>
    removeNotification({ accountId: 1, unreadCount, count, notification: item(id) });

  test('HTTP delete of an unread row lowers both counts and the badge', () => {
    let state = fetched(undefined, 'a', arg, page('1', range(1, 3), 3, 3));
    state = reducer(state, notificationActions.delete.fulfilled(1, 'd', 1));
    expect(state.unreadCount).toBe(2);
    expect(state.totalCount).toBe(2);
    expect(updateBadgeCount).toHaveBeenLastCalledWith({ count: 2 });
  });

  test('deleting a read row leaves the unread count alone', () => {
    let state = fetched(undefined, 'a', arg, page('1', [item(1, 999, 'x'), item(2)], 2, 1));
    state = reducer(state, notificationActions.delete.fulfilled(1, 'd', 1));
    expect(state.unreadCount).toBe(1);
    expect(state.totalCount).toBe(1);
  });

  test('socket first then HTTP never counts twice', () => {
    let state = fetched(undefined, 'a', arg, page('1', range(1, 3), 3, 3));
    state = reducer(state, removed(1, 2, 2));
    state = reducer(state, notificationActions.delete.fulfilled(1, 'd', 1));
    expect(state.unreadCount).toBe(2);
    expect(state.totalCount).toBe(2);
  });

  test('HTTP first then socket ends on the event snapshot', () => {
    let state = fetched(undefined, 'a', arg, page('1', range(1, 3), 3, 3));
    state = reducer(state, notificationActions.delete.fulfilled(1, 'd', 1));
    state = reducer(state, removed(1, 2, 2));
    expect(state.unreadCount).toBe(2);
    expect(state.totalCount).toBe(2);
  });
});

describe('bulk and unread responses are fenced (CORRECTNESS-06)', () => {
  test('mark-all does not paint a notification delivered meanwhile as read', () => {
    let state = fetched(undefined, 'a', arg, page('1', range(1, 2), 2, 2));
    state = reducer(state, notificationActions.markAllAsRead.pending('all', undefined));
    state = reducer(
      state,
      updateNotification({ accountId: 1, count: 3, unreadCount: 1, notification: item(3) }),
    );
    state = reducer(state, notificationActions.markAllAsRead.fulfilled(undefined, 'all'));
    expect(state.entities[1]?.readAt).toBeTruthy();
    expect(state.entities[3]?.readAt).toBeFalsy();
    expect(state.unreadCount).toBe(1);
    expect(state.reloadToken).toBe(1);
  });

  test('mark-all with no concurrent change zeroes the count', () => {
    let state = fetched(undefined, 'a', arg, page('1', range(1, 2), 2, 2));
    state = reducer(state, notificationActions.markAllAsRead.pending('all', undefined));
    state = reducer(state, notificationActions.markAllAsRead.fulfilled(undefined, 'all'));
    expect(state.unreadCount).toBe(0);
    expect(state.reloadToken).toBe(0);
  });

  test('a delayed unread response cannot undo a later read event', () => {
    let state = fetched(undefined, 'a', arg, page('1', [item(1, 999, 'x')], 1, 0));
    state = reducer(state, notificationActions.markAsUnread.pending('u', 1));
    state = reducer(
      state,
      updateNotification({
        accountId: 1,
        count: 1,
        unreadCount: 0,
        notification: item(1, 999, 'later'),
      }),
    );
    state = reducer(state, notificationActions.markAsUnread.fulfilled(1, 'u', 1));
    expect(state.entities[1]?.readAt).toBe('later');
    expect(state.unreadCount).toBe(0);
  });

  test('clear-read keeps a row that was marked read after the request started', () => {
    let state = fetched(undefined, 'a', arg, page('1', [item(1, 999, 'x'), item(2)], 2, 1));
    state = reducer(state, notificationActions.deleteAllRead.pending('c', undefined));
    state = reducer(
      state,
      updateNotification({
        accountId: 1,
        count: 2,
        unreadCount: 0,
        notification: item(2, 998, 'now'),
      }),
    );
    state = reducer(state, notificationActions.deleteAllRead.fulfilled(undefined, 'c'));
    expect(state.ids).toEqual([2]);
  });

  test('destructive and bulk thunks do nothing once the session changed', async () => {
    const headers = { uid: 'u', client: 'c', 'access-token': 't' };
    let generation = 0;
    const getState = () =>
      ({
        auth: { user: { id: 1, account_id: 2 }, headers },
        settings: { installationUrl: 'https://example.test' },
        notifications: { generation, requests: {}, versions: {} },
      }) as unknown as RootState;
    const clear = jest.spyOn(NotificationService, 'deleteAllRead').mockImplementation(async () => {
      generation = 1;
    });
    const result = await notificationActions.deleteAllRead()(jest.fn(), getState, undefined);
    expect(notificationActions.deleteAllRead.rejected.match(result)).toBe(true);
    generation = 0;
    const read = jest.spyOn(NotificationService, 'markAllAsRead').mockImplementation(async () => {
      generation = 1;
    });
    const readResult = await notificationActions.markAllAsRead()(jest.fn(), getState, undefined);
    expect(notificationActions.markAllAsRead.rejected.match(readResult)).toBe(true);
    clear.mockRestore();
    read.mockRestore();
  });
});

describe('redundant read events (PERF-10)', () => {
  test('an identical update keeps entity identity and does not touch the badge', () => {
    let state = fetched(undefined, 'a', arg, page('1', [item(1, 999, 'x')], 1, 0));
    jest.clearAllMocks();
    const before = state.entities;
    const next = reducer(
      state,
      updateNotification({
        accountId: 1,
        count: 1,
        unreadCount: 0,
        notification: item(1, 999, 'x'),
      }),
    );
    expect(next.entities).toBe(before);
    expect(next.revision).toBe(state.revision + 1);
    expect(updateBadgeCount).not.toHaveBeenCalled();
    state = reducer(
      next,
      updateNotification({
        accountId: 1,
        count: 1,
        unreadCount: 1,
        notification: item(1, 999, undefined),
      }),
    );
    expect(updateBadgeCount).toHaveBeenCalledWith({ count: 1 });
  });
});

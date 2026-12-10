import reducer, {
  removeNotification,
  requestNotificationsReload,
  resetNotifications,
} from '../notificationSlice';
import { notificationActions } from '../notificationAction';
import { NotificationService } from '../notificationService';
import { apiService } from '@/services/APIService';
import type { Notification } from '@/types/Notification';

jest.mock('@/utils/pushUtils', () => ({ updateBadgeCount: jest.fn() }));

const item = (id: number, readAt?: string) => ({ id, readAt }) as Notification;
const response = (payload: Notification[]) => ({
  payload,
  meta: { currentPage: '1', unreadCount: 1, count: payload.length },
});
const fetchArg = { page: 1, sort_order: 'desc' as const };

function loaded() {
  const state = reducer(
    undefined,
    notificationActions.fetchNotifications.pending('fetch', fetchArg),
  );
  return reducer(
    state,
    notificationActions.fetchNotifications.fulfilled(
      response([item(1, 'x'), item(2), item(3, 'y')]),
      'fetch',
      fetchArg,
    ),
  );
}

test('service posts destroy_all with type read', async () => {
  const post = jest.spyOn(apiService, 'post').mockResolvedValue({} as never);
  await NotificationService.deleteAllRead();
  expect(post).toHaveBeenCalledWith('notifications/destroy_all', { type: 'read' }, undefined);
  post.mockRestore();
});

test('thunk rejects when the service fails', async () => {
  jest.spyOn(NotificationService, 'deleteAllRead').mockRejectedValue(new Error('offline'));
  const headers = { uid: 'u', client: 'c', 'access-token': 't' };
  const getState = () =>
    ({
      auth: { user: { id: 1, account_id: 2 }, headers },
      settings: { installationUrl: 'https://example.test' },
      notifications: { generation: 0, requests: {}, versions: {} },
    }) as never;
  const result = await notificationActions.deleteAllRead()(jest.fn(), getState, undefined);
  expect(notificationActions.deleteAllRead.rejected.match(result)).toBe(true);
});

test('fulfilled removes only read rows and adjusts totalCount', () => {
  const before = loaded();
  const state = reducer(before, notificationActions.deleteAllRead.fulfilled(undefined, 'r'));
  expect(state.ids).toEqual([2]);
  expect(state.totalCount).toBe(1);
  expect(state.unreadCount).toBe(before.unreadCount);
});

test('in-flight fetch does not re-add cleared rows', () => {
  let state = loaded();
  state = reducer(state, notificationActions.fetchNotifications.pending('old', fetchArg));
  state = reducer(state, notificationActions.deleteAllRead.fulfilled(undefined, 'r'));
  state = reducer(
    state,
    notificationActions.fetchNotifications.fulfilled(
      response([item(1, 'x'), item(2), item(3, 'y')]),
      'old',
      fetchArg,
    ),
  );
  expect(state.ids).toEqual([2]);
});

test('rejected leaves state unchanged', () => {
  const before = loaded();
  const state = reducer(before, notificationActions.deleteAllRead.rejected(new Error('x'), 'r'));
  expect(state).toEqual(before);
});

describe('pagination reload after clear', () => {
  const page = (n: string, payload: Notification[]) => ({
    payload,
    meta: { currentPage: n, unreadCount: 2, count: 5 },
  });
  const removed = (id: number) =>
    removeNotification({
      accountId: 1,
      count: 0,
      unreadCount: 2,
      notification: item(id, 'x'),
    } as never);
  function multiPage() {
    const a1 = { page: 1, sort_order: 'desc' as const };
    const a2 = { page: 2, sort_order: 'desc' as const };
    let state = reducer(undefined, notificationActions.fetchNotifications.pending('p1', a1));
    state = reducer(
      state,
      notificationActions.fetchNotifications.fulfilled(
        page('1', [item(1, 'x'), item(2), item(3, 'x')]),
        'p1',
        a1,
      ),
    );
    state = reducer(state, notificationActions.fetchNotifications.pending('p2', a2));
    return reducer(
      state,
      notificationActions.fetchNotifications.fulfilled(
        page('2', [item(4), item(5, 'x')]),
        'p2',
        a2,
      ),
    );
  }

  test('first removal after clear bumps reloadToken exactly once', () => {
    let state = reducer(multiPage(), notificationActions.deleteAllRead.fulfilled(undefined, 'r'));
    expect([...state.ids].sort()).toEqual([2, 4]);
    expect(state.clearReadPending).toBe(true);
    expect(state.reloadToken).toBe(0);
    state = reducer(state, removed(1));
    expect(state.clearReadPending).toBe(false);
    expect(state.reloadToken).toBe(1);
    state = reducer(state, removed(3));
    expect(state.reloadToken).toBe(1);
    state = reducer(state, requestNotificationsReload());
    expect(state.reloadToken).toBe(1);
  });

  test('timeout fallback bumps only while pending', () => {
    let state = reducer(multiPage(), notificationActions.deleteAllRead.fulfilled(undefined, 'r'));
    state = reducer(state, requestNotificationsReload());
    expect(state.reloadToken).toBe(1);
    expect(state.clearReadPending).toBe(false);
  });

  test('reset clears pending flag and a fresh page 1 shows all unread rows', () => {
    let state = reducer(multiPage(), notificationActions.deleteAllRead.fulfilled(undefined, 'r'));
    state = reducer(state, resetNotifications());
    expect(state.clearReadPending).toBe(false);
    const a1 = { page: 1, sort_order: 'desc' as const };
    state = reducer(state, notificationActions.fetchNotifications.pending('fresh', a1));
    state = reducer(
      state,
      notificationActions.fetchNotifications.fulfilled(
        page('1', [item(2), item(4), item(6)]),
        'fresh',
        a1,
      ),
    );
    expect([...state.ids].sort()).toEqual([2, 4, 6]);
  });
});

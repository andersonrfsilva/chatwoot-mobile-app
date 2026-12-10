import reducer from '../notificationSlice';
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
  expect(post).toHaveBeenCalledWith('notifications/destroy_all', { type: 'read' });
  post.mockRestore();
});

test('thunk rejects when the service fails', async () => {
  jest.spyOn(NotificationService, 'deleteAllRead').mockRejectedValue(new Error('offline'));
  const result = await notificationActions.deleteAllRead()(jest.fn(), jest.fn(), undefined);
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

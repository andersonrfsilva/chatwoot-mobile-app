import { createSlice, createEntityAdapter, PayloadAction } from '@reduxjs/toolkit';
import type {
  InboxSortTypes,
  NotificationCreatedResponse,
  NotificationRemovedResponse,
  NotificationResponse,
} from './notificationTypes';
import { Notification } from '@/types/Notification';
import { notificationActions } from './notificationAction';
import { updateBadgeCount } from '@/utils/pushUtils';

export interface NotificationState {
  unreadCount: number;
  totalCount: number;
  currentPage: string;
  error: string | null;
  revision: number;
  generation: number;
  versions: Record<number, number>;
  requests: Record<string, { id: number; version: number }>;
  // Bulk requests (read-all, clear-read) by request id, with the revision they started at.
  bulkRequests: Record<string, number>;
  fetchRequest?: { id: string; revision: number };
  clearReadPending: boolean;
  reloadToken: number;
  uiFlags: {
    isLoading: boolean;
    isAllNotificationsRead: boolean;
    isAllNotificationsFetched: boolean;
  };
}

export const notificationsAdapter = createEntityAdapter<Notification>();

// Chatwoot returns 15 notifications per page; a shorter page is the last one.
const PAGE_SIZE = 15;

type SliceState = ReturnType<typeof notificationsAdapter.getInitialState<NotificationState>>;

// Drops loaded rows that an accepted page-1 response proves are gone. Page 1 only establishes
// the rows newer than its oldest entry (in sort order), or every row when it is the whole set.
// Rows changed locally after the request started are newer than the response and are kept.
const removeStaleRows = (
  state: SliceState,
  response: NotificationResponse,
  sortOrder: InboxSortTypes,
  revision: number,
) => {
  const { payload, meta } = response;
  const returned = new Set(payload.map(notification => notification.id));
  const complete = payload.length < PAGE_SIZE && payload.length >= meta.count;
  const times = payload.map(notification => notification.createdAt);
  const bound = sortOrder === 'desc' ? Math.min(...times) : Math.max(...times);
  const stale: number[] = [];
  Object.values(state.entities).forEach(notification => {
    if (!notification || returned.has(notification.id)) return;
    if ((state.versions[notification.id] ?? 0) > revision) return;
    const inRange =
      sortOrder === 'desc' ? notification.createdAt > bound : notification.createdAt < bound;
    if (complete || inRange) stale.push(notification.id);
  });
  notificationsAdapter.removeMany(state, stale);
};

const initialState = notificationsAdapter.getInitialState<NotificationState>({
  unreadCount: 0,
  totalCount: 0,
  currentPage: '1',
  error: null,
  revision: 0,
  generation: 0,
  versions: {},
  requests: {},
  bulkRequests: {},
  clearReadPending: false,
  reloadToken: 0,
  uiFlags: {
    isLoading: false,
    isAllNotificationsRead: false,
    isAllNotificationsFetched: false,
  },
});

// Applies the counts carried by a socket event; the badge is only touched when the count moves.
const setAuthoritativeCounts = (state: SliceState, unreadCount?: number, count?: number) => {
  if (typeof unreadCount === 'number') {
    if (state.unreadCount !== unreadCount) {
      state.unreadCount = unreadCount;
      updateBadgeCount({ count: unreadCount });
    }
  }
  if (typeof count === 'number') state.totalCount = count;
};

const notificationsSlice = createSlice({
  name: 'notifications',
  initialState,
  reducers: {
    resetNotifications: state => {
      notificationsAdapter.removeAll(state);
      state.unreadCount = 0;
      state.totalCount = 0;
      state.currentPage = '1';
      state.error = null;
      state.revision += 1;
      state.generation += 1;
      state.versions = {};
      state.requests = {};
      state.bulkRequests = {};
      state.fetchRequest = undefined;
      state.uiFlags.isAllNotificationsFetched = false;
      state.clearReadPending = false;
    },
    requestNotificationsReload: state => {
      if (!state.clearReadPending) return;
      state.clearReadPending = false;
      state.reloadToken += 1;
    },
    addNotification(state, action: PayloadAction<NotificationCreatedResponse>) {
      const { notification, unreadCount } = action.payload;
      state.revision += 1;
      state.versions[notification.id] = state.revision;
      notificationsAdapter.addOne(state, notification);
      state.unreadCount = unreadCount;
      updateBadgeCount({ count: unreadCount });
    },
    removeNotification(state, action: PayloadAction<NotificationRemovedResponse>) {
      const { notification, unreadCount, count } = action.payload;
      state.revision += 1;
      state.versions[notification.id] = state.revision;
      notificationsAdapter.removeOne(state, notification.id);
      setAuthoritativeCounts(state, unreadCount, count);
      if (state.clearReadPending) {
        state.clearReadPending = false;
        state.reloadToken += 1;
      }
    },
    updateNotification(state, action: PayloadAction<NotificationCreatedResponse>) {
      const { notification, unreadCount, count } = action.payload;
      state.revision += 1;
      state.versions[notification.id] = state.revision;
      const existing = state.entities[notification.id];
      if (!existing) {
        notificationsAdapter.addOne(state, notification);
      } else if (existing.readAt !== notification.readAt) {
        notificationsAdapter.updateOne(state, {
          id: notification.id,
          changes: { readAt: notification.readAt },
        });
      }
      setAuthoritativeCounts(state, unreadCount, count);
    },
  },
  extraReducers: builder => {
    builder
      // Fetch notifications
      .addCase(notificationActions.fetchNotifications.pending, (state, action) => {
        state.fetchRequest = { id: action.meta.requestId, revision: state.revision };
        state.uiFlags.isLoading = true;
        state.error = null;
      })
      .addCase(notificationActions.fetchNotifications.fulfilled, (state, action) => {
        if (state.fetchRequest?.id !== action.meta.requestId) return;
        const revision = state.fetchRequest.revision;
        state.fetchRequest = undefined;
        state.uiFlags.isLoading = false;
        const { reconcile } = action.meta.arg;
        const { meta, payload } = action.payload;
        const isPageOne = meta.currentPage === '1';
        // Any change during the request makes its snapshot older than local state.
        const upToDate = revision === state.revision;
        if (isPageOne && !reconcile && upToDate) {
          notificationsAdapter.setAll(state, payload);
        } else {
          if (isPageOne) {
            removeStaleRows(state, action.payload, action.meta.arg.sort_order, revision);
          }
          notificationsAdapter.upsertMany(
            state,
            payload.filter(notification => (state.versions[notification.id] ?? 0) <= revision),
          );
        }
        if (upToDate) {
          state.unreadCount = meta.unreadCount;
          state.totalCount = meta.count;
          updateBadgeCount({ count: meta.unreadCount });
        }
        if (!reconcile) {
          state.currentPage = meta.currentPage;
          state.uiFlags.isAllNotificationsFetched = payload.length < PAGE_SIZE;
        }
      })
      .addCase(notificationActions.fetchNotifications.rejected, (state, action) => {
        if (state.fetchRequest?.id !== action.meta.requestId) return;
        state.fetchRequest = undefined;
        state.uiFlags.isLoading = false;
        // Ignore responses fenced during an account switch; a fresh fetch is already running.
        if (action.error?.name === 'CanceledError') {
          return;
        }
        state.error = (action.payload as string) ?? 'Failed to fetch notifications';
      })
      .addCase(notificationActions.delete.fulfilled, (state, action: PayloadAction<number>) => {
        state.revision += 1;
        state.versions[action.payload] = state.revision;
        const removed = state.entities[action.payload];
        notificationsAdapter.removeOne(state, action.payload);
        // A socket event carries the authoritative counts; without one, adjust locally. An
        // event that arrived first already removed the row, so this never counts twice.
        if (removed) {
          state.totalCount = Math.max(0, state.totalCount - 1);
          if (!removed.readAt) {
            state.unreadCount = Math.max(0, state.unreadCount - 1);
            updateBadgeCount({ count: state.unreadCount });
          }
        }
      })
      .addCase(notificationActions.deleteAllRead.pending, (state, action) => {
        state.bulkRequests[action.meta.requestId] = state.revision;
      })
      .addCase(notificationActions.deleteAllRead.rejected, (state, action) => {
        delete state.bulkRequests[action.meta.requestId];
      })
      .addCase(notificationActions.deleteAllRead.fulfilled, (state, action) => {
        // Rows read or changed after the request started were not necessarily deleted.
        const started = state.bulkRequests[action.meta.requestId] ?? state.revision;
        delete state.bulkRequests[action.meta.requestId];
        state.revision += 1;
        const ids: number[] = [];
        Object.values(state.entities).forEach(notification => {
          if (notification?.readAt && (state.versions[notification.id] ?? 0) <= started) {
            state.versions[notification.id] = state.revision;
            ids.push(notification.id);
          }
        });
        notificationsAdapter.removeMany(state, ids);
        state.totalCount = Math.max(0, state.totalCount - ids.length);
        state.clearReadPending = true;
      })
      .addCase(notificationActions.markAllAsRead.pending, (state, action) => {
        state.bulkRequests[action.meta.requestId] = state.revision;
      })
      .addCase(notificationActions.markAllAsRead.rejected, (state, action) => {
        delete state.bulkRequests[action.meta.requestId];
      })
      .addCase(notificationActions.markOneAsRead.pending, (state, action) => {
        const id = action.meta.arg;
        state.requests[action.meta.requestId] = { id, version: state.versions[id] ?? 0 };
      })
      .addCase(notificationActions.markAllAsRead.fulfilled, (state, action) => {
        const started = state.bulkRequests[action.meta.requestId] ?? state.revision;
        delete state.bulkRequests[action.meta.requestId];
        const untouched = started === state.revision;
        state.revision += 1;
        // Only rows unchanged since the request started can be confirmed read.
        Object.values(state.entities).forEach(notification => {
          if (notification && (state.versions[notification.id] ?? 0) <= started) {
            state.versions[notification.id] = state.revision;
            notificationsAdapter.updateOne(state, {
              id: notification.id,
              changes: { readAt: new Date().toISOString() },
            });
          }
        });
        if (untouched) {
          state.unreadCount = 0;
          updateBadgeCount({ count: 0 });
        } else {
          // Newer events changed rows and counts; reload page 1 for authoritative numbers.
          state.reloadToken += 1;
        }
      })
      .addCase(notificationActions.markAsUnread.pending, (state, action) => {
        const id = action.meta.arg;
        state.requests[action.meta.requestId] = { id, version: state.versions[id] ?? 0 };
      })
      .addCase(notificationActions.markAsUnread.rejected, (state, action) => {
        delete state.requests[action.meta.requestId];
      })
      .addCase(notificationActions.markAsUnread.fulfilled, (state, action) => {
        const notificationId = action.payload;
        const request = state.requests[action.meta.requestId];
        delete state.requests[action.meta.requestId];
        // A newer event for this row wins over a delayed unread response.
        if (request && (state.versions[notificationId] ?? 0) !== request.version) return;
        state.revision += 1;
        state.versions[notificationId] = state.revision;
        const wasRead = !!state.entities[notificationId]?.readAt;
        notificationsAdapter.updateOne(state, {
          id: notificationId,
          changes: { readAt: undefined },
        });
        if (wasRead) state.unreadCount += 1;
        updateBadgeCount({ count: state.unreadCount });
      })
      .addCase(notificationActions.markOneAsRead.fulfilled, (state, action) => {
        const request = state.requests[action.meta.requestId];
        delete state.requests[action.meta.requestId];
        if (request) {
          const { id, version } = request;
          const notification = state.entities[id];
          if (notification && !notification.readAt && (state.versions[id] ?? 0) === version) {
            notification.readAt = new Date().toISOString();
            state.revision += 1;
            state.versions[id] = state.revision;
            state.unreadCount = Math.max(0, state.unreadCount - 1);
          }
        }
        updateBadgeCount({ count: state.unreadCount });
      })
      .addCase(notificationActions.markOneAsRead.rejected, (state, action) => {
        delete state.requests[action.meta.requestId];
      });
  },
});

export const {
  resetNotifications,
  requestNotificationsReload,
  addNotification,
  removeNotification,
  updateNotification,
} = notificationsSlice.actions;
export default notificationsSlice.reducer;

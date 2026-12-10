import { createAsyncThunk } from '@reduxjs/toolkit';
import { NotificationService } from './notificationService';
import type { NotificationResponse, ApiErrorResponse, InboxSortTypes } from './notificationTypes';
import { AxiosError } from 'axios';

import type { AuthState } from '@/store/auth/authSlice';
import type { Notification } from '@/types/Notification';
import type { NotificationState } from './notificationSlice';

export type NotificationReadState = {
  auth: Pick<AuthState, 'user' | 'headers'>;
  settings: { installationUrl: string };
  notifications: Pick<NotificationState, 'generation' | 'requests' | 'versions'> & {
    entities: Record<number, Notification | undefined>;
  };
};

// Captures the session that started a request so a later account switch or reset can discard it.
const captureSession = (getState: () => NotificationReadState) => {
  const initial = getState();
  const accountId = initial.auth.user?.account_id;
  const userId = initial.auth.user?.id;
  const headers = initial.auth.headers;
  const installationUrl = initial.settings.installationUrl;
  const generation = initial.notifications.generation;
  const sessionCurrent = () => {
    const state = getState();
    return (
      !!accountId &&
      !!userId &&
      !!headers &&
      !!installationUrl &&
      state.auth.user?.account_id === accountId &&
      state.auth.user?.id === userId &&
      state.auth.headers === headers &&
      state.settings.installationUrl === installationUrl &&
      state.notifications.generation === generation
    );
  };
  return { config: { accountId, sessionCurrent }, sessionCurrent };
};

export const notificationActions = {
  fetchNotifications: createAsyncThunk<
    NotificationResponse,
    { page: number; sort_order: InboxSortTypes; reconcile?: boolean },
    { state: { notifications: Pick<NotificationState, 'fetchRequest' | 'currentPage'> } }
  >(
    'notifications/fetchNotifications',
    async (payload, { rejectWithValue }) => {
      try {
        return await NotificationService.getNotifications(payload.page, payload.sort_order);
      } catch (error) {
        const { response } = error as AxiosError<ApiErrorResponse>;
        if (!response) {
          throw error;
        }
        return rejectWithValue(response.data);
      }
    },
    {
      // Only one fetch is accepted at a time, so a refresh or an out-of-order page must not
      // replace a request in flight and silently discard its page.
      condition: (arg, { getState }) => {
        const { fetchRequest, currentPage } = getState().notifications;
        if (arg.reconcile) return !fetchRequest;
        if (arg.page > 1) return !fetchRequest && arg.page === Number(currentPage) + 1;
        return true;
      },
    },
  ),

  markOneAsRead: createAsyncThunk<number, number, { state: NotificationReadState }>(
    'notifications/markOneAsRead',
    async (notificationId, { getState, rejectWithValue }) => {
      const { config, sessionCurrent } = captureSession(getState);
      try {
        if (!sessionCurrent()) return rejectWithValue('Notification read canceled');
        await NotificationService.markOneAsRead(notificationId, config);
        if (!sessionCurrent()) return rejectWithValue('Notification read canceled');
        return notificationId;
      } catch {
        return rejectWithValue('Failed to mark notification as read');
      }
    },
    {
      condition: (id, { getState }) =>
        !Object.values(getState().notifications.requests).some(request => request.id === id),
    },
  ),

  deleteAllRead: createAsyncThunk<void, void, { state: NotificationReadState }>(
    'notifications/deleteAllRead',
    async (_, { getState, rejectWithValue }) => {
      const { config, sessionCurrent } = captureSession(getState);
      try {
        if (!sessionCurrent()) return rejectWithValue('Notification clear canceled');
        await NotificationService.deleteAllRead(config);
        if (!sessionCurrent()) return rejectWithValue('Notification clear canceled');
      } catch (error) {
        return rejectWithValue(error);
      }
    },
  ),

  markAllAsRead: createAsyncThunk<void, void, { state: NotificationReadState }>(
    'notifications/markAllAsRead',
    async (_, { getState, rejectWithValue }) => {
      const { config, sessionCurrent } = captureSession(getState);
      try {
        if (!sessionCurrent()) return rejectWithValue('Notification read canceled');
        await NotificationService.markAllAsRead(config);
        if (!sessionCurrent()) return rejectWithValue('Notification read canceled');
      } catch (error) {
        return rejectWithValue(error);
      }
    },
  ),

  markAsUnread: createAsyncThunk<number, number, { state: NotificationReadState }>(
    'notifications/markAsUnread',
    async (notificationId, { getState, rejectWithValue }) => {
      const { config, sessionCurrent } = captureSession(getState);
      try {
        if (!sessionCurrent()) return rejectWithValue('Notification unread canceled');
        await NotificationService.markAsUnread(notificationId, config);
        if (!sessionCurrent()) return rejectWithValue('Notification unread canceled');
        return notificationId;
      } catch (error) {
        return rejectWithValue(error);
      }
    },
  ),
  delete: createAsyncThunk<number, number, { state: NotificationReadState }>(
    'notifications/delete',
    async (notificationId, { getState, rejectWithValue }) => {
      const { config, sessionCurrent } = captureSession(getState);
      try {
        if (!sessionCurrent()) return rejectWithValue('Notification delete canceled');
        await NotificationService.delete(notificationId, config);
        if (!sessionCurrent()) return rejectWithValue('Notification delete canceled');
        return notificationId;
      } catch (error) {
        return rejectWithValue(error);
      }
    },
  ),
};

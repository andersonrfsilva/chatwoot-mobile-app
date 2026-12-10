import axios from 'axios';
import { apiService, type AccountScopedRequestConfig } from '@/services/APIService';
import type {
  NotificationSettings,
  NotificationSettingsPayload,
  PushPayload,
  VoipPushPayload,
  RemoveDevicePayload,
} from './settingsTypes';

export class SettingsService {
  static async verifyInstallationUrl(url: string): Promise<boolean> {
    try {
      await axios.get(`${url}api`);
      return true;
    } catch {
      return false;
    }
  }

  static async getNotificationSettings(): Promise<NotificationSettings> {
    const response = await apiService.get<NotificationSettings>('notification_settings');
    return response.data;
  }

  static async updateNotificationSettings(
    payload: NotificationSettingsPayload,
  ): Promise<NotificationSettings> {
    const response = await apiService.put<NotificationSettings>('notification_settings', payload);
    return response.data;
  }

  static async getChatwootVersion(installationUrl: string): Promise<{ version: string }> {
    const response = await axios.get(`${installationUrl}api`);
    return response.data;
  }

  static async saveDeviceDetails(
    payload: PushPayload,
    android = false,
    sessionCurrent?: () => boolean,
  ): Promise<{ fcmToken: string }> {
    const config: AccountScopedRequestConfig = android
      ? { timeout: 10000, sessionCurrent }
      : { sessionCurrent };
    const response = await apiService.post<{ fcmToken: string }>(
      'notification_subscriptions',
      payload,
      config,
    );
    return response.data;
  }

  static async saveVoipToken(
    payload: VoipPushPayload,
    sessionCurrent?: () => boolean,
  ): Promise<void> {
    const config: AccountScopedRequestConfig = { sessionCurrent };
    await apiService.post('notification_subscriptions', payload, config);
  }

  // Bounded so a stalled DELETE cannot hold up sign-out; `sessionCurrent` keeps it from being
  // sent with another session's credentials.
  static async removeDevice(
    payload: RemoveDevicePayload,
    sessionCurrent?: () => boolean,
  ): Promise<void> {
    const config: AccountScopedRequestConfig = {
      data: payload,
      timeout: 10000,
      sessionCurrent,
    };
    await apiService.delete('notification_subscriptions', config);
  }
}

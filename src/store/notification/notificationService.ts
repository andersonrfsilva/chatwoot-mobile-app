import { apiService, type AccountScopedRequestConfig } from '@/services/APIService';
import type {
  NotificationResponse,
  NotificationAPIResponse,
  InboxSortTypes,
} from './notificationTypes';
import { transformNotification, transformNotificationMeta } from '@/utils/camelCaseKeys';

export class NotificationService {
  static async getNotifications(
    page: number = 1,
    sort_order: InboxSortTypes,
  ): Promise<NotificationResponse> {
    const response = await apiService.get<NotificationAPIResponse>(
      `notifications?sort_order=${sort_order}&includes[]=snoozed&includes[]=read&page=${page}`,
    );
    const { payload, meta } = response.data.data;
    const notifications = payload.map(transformNotification);
    return {
      payload: notifications,
      meta: transformNotificationMeta(meta),
    };
  }

  static async markAllAsRead(config?: AccountScopedRequestConfig): Promise<void> {
    await apiService.post(`notifications/read_all`, undefined, config);
  }

  static async deleteAllRead(config?: AccountScopedRequestConfig): Promise<void> {
    await apiService.post('notifications/destroy_all', { type: 'read' }, config);
  }

  static async markOneAsRead(
    notificationId: number,
    config: AccountScopedRequestConfig,
  ): Promise<void> {
    await apiService.put(`notifications/${notificationId}`, undefined, config);
  }

  static async markAsUnread(
    notificationId: number,
    config?: AccountScopedRequestConfig,
  ): Promise<void> {
    await apiService.post(`notifications/${notificationId}/unread`, undefined, config);
  }

  static async delete(notificationId: number, config?: AccountScopedRequestConfig): Promise<void> {
    await apiService.delete(`notifications/${notificationId}`, config);
  }
}

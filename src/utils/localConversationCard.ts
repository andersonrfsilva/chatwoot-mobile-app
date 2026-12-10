import type { NotificationCreatedResponse } from '@/store/notification/notificationTypes';

const positiveId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export const localConversationCard = (
  event: NotificationCreatedResponse,
  origin: string,
  userId: number,
): Record<string, string> | undefined => {
  const notification = event.notification;
  if (!notification || notification.user?.id !== userId || notification.readAt) return;
  if (
    ![
      'assigned_conversation_new_message',
      'participating_conversation_new_message',
      'conversation_mention',
    ].includes(notification.notificationType)
  )
    return;
  const message =
    notification.primaryActorType === 'Message'
      ? notification.primaryActor
      : notification.secondaryActor;
  if (
    notification.primaryActorType !== 'Message' &&
    notification.primaryActorType !== 'Conversation'
  )
    return;
  if (
    !message ||
    !positiveId(message.id) ||
    !positiveId(message.conversationId) ||
    !positiveId(message.createdAt) ||
    !positiveId(event.accountId) ||
    (notification.accountId != null && notification.accountId !== event.accountId) ||
    (notification.primaryActorType === 'Conversation' &&
      notification.primaryActor?.id !== message.conversationId) ||
    typeof notification.pushMessageTitle !== 'string' ||
    !notification.pushMessageTitle.trim() ||
    typeof notification.pushMessageBody !== 'string' ||
    !notification.pushMessageBody.trim()
  )
    return;
  const createdMs = message.createdAt * 1000;
  if (!Number.isSafeInteger(createdMs)) return;
  return {
    cw_card: 'v1',
    cw_origin: origin,
    cw_recipient: String(userId),
    cw_account: String(event.accountId),
    cw_conversation: String(message.conversationId),
    cw_message: String(message.id),
    cw_created_ms: String(createdMs),
    cw_title: notification.pushMessageTitle,
    cw_body: notification.pushMessageBody,
  };
};

import { localConversationCard } from '../localConversationCard';
import type { NotificationCreatedResponse } from '@/store/notification/notificationTypes';

const event = {
  accountId: 4,
  notification: {
    user: { id: 7 },
    accountId: 4,
    notificationType: 'assigned_conversation_new_message',
    primaryActorType: 'Conversation',
    primaryActor: { id: 12 },
    secondaryActor: { id: 31, conversationId: 12, createdAt: 1700000000 },
    pushMessageTitle: 'Alice',
    pushMessageBody: 'Hello',
    readAt: null,
  },
} as unknown as NotificationCreatedResponse;

test('maps the actual conversation notification and its message', () => {
  expect(localConversationCard(event, 'https://example.test', 7)).toEqual({
    cw_card: 'v1',
    cw_origin: 'https://example.test',
    cw_recipient: '7',
    cw_account: '4',
    cw_conversation: '12',
    cw_message: '31',
    cw_created_ms: '1700000000000',
    cw_title: 'Alice',
    cw_body: 'Hello',
  });
});

test('rejects another user or mismatched conversation', () => {
  expect(localConversationCard(event, 'https://example.test', 8)).toBeUndefined();
  expect(
    localConversationCard(
      {
        ...event,
        notification: {
          ...event.notification,
          secondaryActor: { id: 31, conversationId: 13, createdAt: 1700000000 },
        },
      },
      'https://example.test',
      7,
    ),
  ).toBeUndefined();
});

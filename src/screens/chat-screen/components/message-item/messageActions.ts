import type { Dispatch } from '@reduxjs/toolkit';
import i18n from '@/i18n';
import { showToast } from '@/utils/toastUtils';
import { conversationActions } from '@/store/conversation/conversationActions';
import type { Message } from '@/types';

// Rows still sending or failed locally carry a device-generated string id (see createPendingMessage);
// only persisted rows have a numeric server id that delete and translate can address.
export const isPersistedMessage = (message: Pick<Message, 'id'>) => typeof message.id === 'number';

export const deleteMessageWithFeedback = async (
  dispatch: Dispatch,
  conversationId: number,
  messageId: number,
) => {
  const result = await dispatch(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    conversationActions.deleteMessage({ conversationId, messageId }) as any,
  );
  const deleted = conversationActions.deleteMessage.fulfilled.match(result);
  showToast({
    message: i18n.t(
      deleted ? 'CONVERSATION.DELETE_MESSAGE_SUCCESS' : 'CONVERSATION.DELETE_MESSAGE_ERROR',
    ),
  });
  return deleted;
};

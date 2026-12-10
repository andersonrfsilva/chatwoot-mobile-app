import { useAppSelector } from '@/hooks';
import { selectConversationById } from '@/store/conversation/conversationSelectors';

// Selects only the fields a row reads, so message-history changes do not rerender every row.
export const useMessageConversationInfo = (conversationId: number) => {
  const channel = useAppSelector(state => {
    const conversation = selectConversationById(state, conversationId);
    return conversation?.channel || conversation?.meta?.channel;
  });
  const inboxId = useAppSelector(state => selectConversationById(state, conversationId)?.inboxId);
  const canReply = useAppSelector(state => selectConversationById(state, conversationId)?.canReply);
  return { channel, inboxId, canReply };
};

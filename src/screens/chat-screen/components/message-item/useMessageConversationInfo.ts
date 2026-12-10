import { useAppSelector } from '@/hooks';
import { selectConversationById } from '@/store/conversation/conversationSelectors';
import { isGroupIdentifier } from './groupSender';

// Selects only the fields a row reads, so message-history changes do not rerender every row.
export const useMessageConversationInfo = (conversationId: number) => {
  const channel = useAppSelector(state => {
    const conversation = selectConversationById(state, conversationId);
    return conversation?.channel || conversation?.meta?.channel;
  });
  const inboxId = useAppSelector(state => selectConversationById(state, conversationId)?.inboxId);
  const canReply = useAppSelector(state => selectConversationById(state, conversationId)?.canReply);
  const isGroup = useAppSelector(state =>
    isGroupIdentifier(selectConversationById(state, conversationId)?.meta?.sender?.identifier),
  );
  return { channel, inboxId, canReply, isGroup };
};

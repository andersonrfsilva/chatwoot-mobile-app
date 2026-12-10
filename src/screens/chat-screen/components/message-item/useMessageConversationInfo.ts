import { useAppSelector } from '@/hooks';
import { selectConversationById } from '@/store/conversation/conversationSelectors';
import { isGroupIdentifier } from './groupSender';
import { readGroupParticipants, type GroupParticipant } from './groupParticipants';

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

const NO_PARTICIPANTS: GroupParticipant[] = [];

// Parsed only when the contact attribute reference changes.
const participantsCache = new WeakMap<object, GroupParticipant[]>();

export const useGroupParticipants = (conversationId: number) =>
  useAppSelector(state => {
    const sender = selectConversationById(state, conversationId)?.meta?.sender;
    if (!isGroupIdentifier(sender?.identifier) || !sender?.customAttributes) {
      return NO_PARTICIPANTS;
    }
    let parsed = participantsCache.get(sender.customAttributes);
    if (!parsed) {
      parsed = readGroupParticipants(sender.customAttributes);
      participantsCache.set(sender.customAttributes, parsed);
    }
    return parsed;
  });

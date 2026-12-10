import { useTailwind } from '@/theme/useTailwind';
import React from 'react';
import Animated from 'react-native-reanimated';

import { Message } from '@/types';
import { Spinner } from '@/components-next';
import { ReplyMessageBubble } from './ReplyMessageBubble';

import { useAppSelector } from '@/hooks';
import { useChatWindowContext } from '@/context';
import { selectConversationById } from '@/store/conversation/conversationSelectors';
import { MESSAGE_STATUS } from '@/constants';
import { MarkdownBubble } from './MarkdownBubble';
import { MessageAttachments } from './MessageAttachments';

const quoteLookups = new WeakMap<Message[], Map<number, Message>>();

// One id -> message map per messages array, so each quote resolves in O(1) instead of scanning.
// Duplicate ids resolve like the displayed list: the newest createdAt wins, later entries win ties.
export const findQuotedMessage = (messages: Message[] | undefined, id: number) => {
  if (!messages) return null;
  let lookup = quoteLookups.get(messages);
  if (!lookup) {
    lookup = new Map();
    for (const message of messages) {
      const current = lookup.get(message.id);
      if (!current || message.createdAt >= current.createdAt) lookup.set(message.id, message);
    }
    quoteLookups.set(messages, lookup);
  }
  return lookup.get(id) ?? null;
};

// Only quoting bubbles subscribe, and only to the quoted message itself.
const QuotedReply = ({ inReplyTo, variant }: { inReplyTo: number; variant: string }) => {
  const { conversationId } = useChatWindowContext();
  const replyMessage = useAppSelector(state =>
    findQuotedMessage(selectConversationById(state, conversationId)?.messages, inReplyTo),
  );
  return replyMessage ? <ReplyMessageBubble replyMessage={replyMessage} variant={variant} /> : null;
};

type ComposedBubbleProps = {
  item: Message;
  variant: string;
  orientation?: string;
};

export const ComposedBubble = (props: ComposedBubbleProps) => {
  const tailwind = useTailwind();
  const { content, private: isPrivate, contentAttributes, status } = props.item as Message;
  const inReplyTo = contentAttributes?.inReplyTo;

  const isMessageSending = status === MESSAGE_STATUS.PROGRESS;

  return (
    <Animated.View style={tailwind.style('flex flex-row')}>
      {isPrivate ? (
        <Animated.View style={tailwind.style('w-[3px] bg-amber-700 h-auto rounded-[4px]')} />
      ) : null}
      <Animated.View style={tailwind.style(isPrivate ? 'pl-2.5' : '')}>
        {inReplyTo ? <QuotedReply inReplyTo={inReplyTo} variant={props.variant} /> : null}
        {content && <MarkdownBubble messageContent={content} variant={props.variant} />}
        {isMessageSending && props.item.attachments && props.item.attachments.length > 0 && (
          <Animated.View style={tailwind.style('flex h-8 w-16 items-center justify-center')}>
            <Spinner size={12} stroke={tailwind.color('text-gray-900')} />
          </Animated.View>
        )}
        <MessageAttachments
          item={props.item}
          variant={props.variant}
          orientation={props.orientation}
        />
      </Animated.View>
    </Animated.View>
  );
};

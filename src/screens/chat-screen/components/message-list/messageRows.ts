import { MESSAGE_TYPES } from '@/constants';
import type { Message } from '@/types';
import { formatDate } from '@/utils/dateTimeUtils';
import { splitGroupSender } from '../message-item/groupSender';

export type DateSeparator = { date: string; type: 'date' };
export type MessageOrDate = Message | DateSeparator;

// In a WhatsApp group every incoming message comes from the group contact; the participant is
// the content prefix, so it is part of the sender.
const senderIdOf = (message: Message, isGroup: boolean) => {
  const id = message.senderId ?? message.sender?.id;
  if (!isGroup || message.messageType !== MESSAGE_TYPES.INCOMING || id == null) return id;
  return `${id}:${splitGroupSender(message)?.name ?? ''}`;
};

/**
 * Determines if a message should be grouped with the next message.
 * @param index - Index of the current message
 * @param list - Flat list of messages and date separators
 */
const shouldGroupWithNext = (index: number, list: MessageOrDate[], isGroup: boolean) => {
  if (index < 0 || index === list.length - 1) return false;

  const current = list[index];
  const next = list[index + 1];

  if ('date' in current || 'date' in next) return false;
  if (!current.id || !next.id) return false;
  if (next.status === 'failed') return false;
  if (senderIdOf(next, isGroup) !== senderIdOf(current, isGroup)) return false;

  const areBothTemplates =
    next.messageType === MESSAGE_TYPES.TEMPLATE && current.messageType === MESSAGE_TYPES.TEMPLATE;
  if (areBothTemplates || current.messageType !== next.messageType) return false;

  // Check if messages are in the same minute by rounding down to nearest minute
  return Math.floor(next.createdAt / 60) === Math.floor(current.createdAt / 60);
};

const isSameSenderAsAbove = (index: number, list: MessageOrDate[], isGroup: boolean) => {
  const current = list[index];
  const above = list[index + 1];
  if (!current || !above || 'date' in current || 'date' in above) return false;
  const currentSenderId = senderIdOf(current, isGroup);
  return (
    !!currentSenderId &&
    currentSenderId === senderIdOf(above, isGroup) &&
    current.messageType === above.messageType
  );
};

type Flags = Pick<
  Message,
  'groupWithNext' | 'groupWithPrevious' | 'sameSenderAsAbove' | 'sameSenderAsBelow'
>;

/**
 * Builds the rows of the inverted list from newest-first messages: each day's messages are
 * followed by its date separator (rendered above them), and every message carries its neighbour
 * flags. The builder keeps the previous row of a message and of a date, and hands it back while
 * the source message and its flags are unchanged, so one new message does not replace every row.
 */
export const createMessageRowBuilder = () => {
  const rowsByMessage = new WeakMap<Message, Message>();
  let separators = new Map<string, DateSeparator>();

  return (messages: Message[], isGroup = false): MessageOrDate[] => {
    const nextSeparators = new Map<string, DateSeparator>();
    const separatorFor = (date: string) => {
      const separator = separators.get(date) ?? { date, type: 'date' as const };
      nextSeparators.set(date, separator);
      return separator;
    };

    const flat: MessageOrDate[] = [];
    const dates = messages.map(message => formatDate(message.createdAt));
    messages.forEach((message, index) => {
      flat.push(message);
      if (index === messages.length - 1 || dates[index + 1] !== dates[index]) {
        flat.push(separatorFor(dates[index]));
      }
    });

    const rows = flat.map((item, index): MessageOrDate => {
      if ('date' in item) return item;
      const flags: Flags = {
        groupWithNext: shouldGroupWithNext(index, flat, isGroup),
        groupWithPrevious: shouldGroupWithNext(index - 1, flat, isGroup),
        sameSenderAsAbove: isSameSenderAsAbove(index, flat, isGroup),
        sameSenderAsBelow: isSameSenderAsAbove(index - 1, flat, isGroup),
      };
      const previous = rowsByMessage.get(item);
      if (
        previous &&
        previous.groupWithNext === flags.groupWithNext &&
        previous.groupWithPrevious === flags.groupWithPrevious &&
        previous.sameSenderAsAbove === flags.sameSenderAsAbove &&
        previous.sameSenderAsBelow === flags.sameSenderAsBelow
      ) {
        return previous;
      }
      const row = { ...item, ...flags };
      rowsByMessage.set(item, row);
      return row;
    });
    separators = nextSeparators;
    return rows;
  };
};

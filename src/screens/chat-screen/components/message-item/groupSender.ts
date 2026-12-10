import type { Message } from '@/types';

// gowa sends WhatsApp group messages as the group contact with "<participant>: <body>", and
// "<participant>: (media)" for media without caption.
const GROUP_SENDER_PREFIX = /^([^\n:]{1,60}): /;
const MEDIA_PLACEHOLDER = '(media)';

export const isGroupIdentifier = (identifier?: string | null) => !!identifier?.endsWith('@g.us');

export const splitGroupSender = (message: Pick<Message, 'content' | 'attachments'>) => {
  const match = message.content?.match(GROUP_SENDER_PREFIX);
  if (!match) return null;
  const body = message.content.slice(match[0].length);
  const hasAttachments = !!message.attachments?.length;
  return {
    name: match[1].trim(),
    body: hasAttachments && body === MEDIA_PLACEHOLDER ? '' : body,
  };
};

const NAME_COLORS = [
  ['#1F7A4D', '#53BDEB'],
  ['#B4235A', '#FF72A1'],
  ['#7B3FBF', '#C49BFF'],
  ['#C25E00', '#FFB066'],
  ['#0B6E99', '#6CD3FF'],
  ['#8A6D00', '#F2D15B'],
  ['#A12C2C', '#FF8A80'],
  ['#2E7D32', '#8BE38F'],
];

// Stable per-name color, like WhatsApp group sender names.
export const senderNameColor = (name: string, isDark: boolean) => {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) | 0;
  return NAME_COLORS[Math.abs(hash) % NAME_COLORS.length][isDark ? 1 : 0];
};

import type { Contact } from '@/types';

export type GroupParticipant = { phone: string; name: string };

const MAX_PARTICIPANTS = 1024;
const PHONE = /^\d{5,20}$/;

// gowa publishes the list as a contact custom attribute; the app camelCases API keys, so accept both.
export const readGroupParticipants = (
  customAttributes?: Contact['customAttributes'] | Record<string, unknown> | null,
): GroupParticipant[] => {
  const attrs = (customAttributes ?? {}) as Record<string, unknown>;
  const raw = attrs.gowaGroupParticipants ?? attrs.gowa_group_participants;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: GroupParticipant[] = [];
  for (const entry of raw.slice(0, MAX_PARTICIPANTS)) {
    if (!entry || typeof entry !== 'object') continue;
    const { phone, name } = entry as Record<string, unknown>;
    if (typeof phone !== 'string' || !PHONE.test(phone) || seen.has(phone)) continue;
    seen.add(phone);
    const label = typeof name === 'string' ? name.trim() : '';
    result.push({ phone, name: label || phone });
  }
  return result;
};

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

export const filterGroupParticipants = (participants: GroupParticipant[], keyword: string) => {
  const needle = fold(keyword.trim());
  if (!needle) return participants;
  return participants.filter(
    ({ name, phone }) => fold(name).includes(needle) || phone.includes(needle),
  );
};

// Brackets/parentheses would break the `@[name](id)` mention syntax of the input.
export const sanitizeMentionName = (name: string) => name.replace(/[[\]()]/g, '').trim();

// `@[Name](5511999990000)` (mentions-input value) -> `@5511999990000` (what gowa turns into a mention).
export const serializeParticipantMentions = (message: string) =>
  message.replace(/@\[[^[\]]*\]\((\d+)\)/g, '@$1');

const MARKDOWN_SPECIAL = /[\\`*_{}[\]()#+\-.!|<>~&]/g;

// Display only: `@5511999990000` -> `@Name` for known participants. The name is escaped so it
// renders as plain text in the markdown bubble.
export const replacePhoneMentions = (content: string, participants: GroupParticipant[]) => {
  if (!content || !participants.length || !content.includes('@')) return content;
  const names = new Map(participants.map(p => [p.phone, p.name]));
  return content.replace(/(?<![\w@])@(\d{5,20})(?!\d)/g, (match, phone: string) => {
    const name = names.get(phone);
    return name ? `@${name.replace(MARKDOWN_SPECIAL, '\\$&')}` : match;
  });
};

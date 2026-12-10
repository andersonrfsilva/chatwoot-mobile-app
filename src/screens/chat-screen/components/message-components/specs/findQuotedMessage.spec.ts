import type { Message } from '@/types';
import { findQuotedMessage } from '../ComposedBubble';

jest.mock('@/hooks', () => ({ useAppSelector: jest.fn() }));
jest.mock('@/context', () => ({ useChatWindowContext: jest.fn() }));
jest.mock('@/theme/useTailwind', () => ({ useTailwind: jest.fn() }));
jest.mock('react-native-reanimated', () => ({ __esModule: true, default: {} }));
jest.mock('@/components-next', () => ({ Spinner: () => null }));
jest.mock('../ReplyMessageBubble', () => ({ ReplyMessageBubble: () => null }));
jest.mock('../MarkdownBubble', () => ({ MarkdownBubble: () => null }));
jest.mock('../MessageAttachments', () => ({ MessageAttachments: () => null }));

const msg = (id: number, createdAt: number, content = '') =>
  ({ id, createdAt, content }) as unknown as Message;

test('resolves a loaded quote and returns null for an unloaded one', () => {
  const messages = [msg(1, 10, 'a'), msg(2, 20, 'b')];
  expect(findQuotedMessage(messages, 2)?.content).toBe('b');
  expect(findQuotedMessage(messages, 99)).toBeNull();
  expect(findQuotedMessage(undefined, 1)).toBeNull();
});

test('duplicate ids resolve to the newest copy, as in the displayed list', () => {
  const messages = [msg(1, 30, 'newer'), msg(1, 10, 'older')];
  expect(findQuotedMessage(messages, 1)?.content).toBe('newer');
});

test('a changed quoted message is picked up through the new array identity', () => {
  const before = [msg(1, 10, 'old text')];
  expect(findQuotedMessage(before, 1)?.content).toBe('old text');
  const after = [msg(1, 10, 'edited')];
  expect(findQuotedMessage(after, 1)?.content).toBe('edited');
});

test('resolving every quote in a large history stays linear', () => {
  const messages = Array.from({ length: 20000 }, (_, i) => msg(i + 1, i));
  const start = Date.now();
  for (let id = 1; id <= 20000; id++) findQuotedMessage(messages, id);
  expect(Date.now() - start).toBeLessThan(1000);
});

import { deleteMessageWithFeedback, isPersistedMessage } from '../messageActions';
import { ConversationService } from '@/store/conversation/conversationService';
import { showToast } from '@/utils/toastUtils';
import i18n from '@/i18n';

jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));

// Runs thunks the way the store would, without a store.
const mockDispatch = (action: unknown) =>
  (action as (d: unknown, g: unknown, e: unknown) => Promise<unknown>)(
    jest.fn(),
    jest.fn(),
    undefined,
  );

afterEach(() => jest.restoreAllMocks());
beforeEach(() => (showToast as jest.Mock).mockClear());

test('failed deletion shows the error toast, never the success one', async () => {
  jest.spyOn(ConversationService, 'deleteMessage').mockRejectedValue(new Error('403'));
  const deleted = await deleteMessageWithFeedback(mockDispatch as never, 1, 2);
  expect(deleted).toBe(false);
  expect(showToast).toHaveBeenCalledTimes(1);
  expect(showToast).toHaveBeenCalledWith({ message: i18n.t('CONVERSATION.DELETE_MESSAGE_ERROR') });
});

test('successful deletion shows the success toast', async () => {
  jest.spyOn(ConversationService, 'deleteMessage').mockResolvedValue({} as never);
  const deleted = await deleteMessageWithFeedback(mockDispatch as never, 1, 2);
  expect(deleted).toBe(true);
  expect(showToast).toHaveBeenCalledWith({
    message: i18n.t('CONVERSATION.DELETE_MESSAGE_SUCCESS'),
  });
});

test('only numeric ids count as persisted', () => {
  expect(isPersistedMessage({ id: 12 })).toBe(true);
  expect(isPersistedMessage({ id: 'a1b2c3d4e5f6' as unknown as number })).toBe(false);
});

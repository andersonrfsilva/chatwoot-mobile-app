import sendMessageReducer, {
  setMessageContent,
  setQuoteMessage,
  updateAttachments,
  updateEmailDraft,
  applyEmailDraftDefaults,
  clearEmailRecipients,
  resetAttachments,
  resetSentMessage,
  resetSendMessageState,
  selectMessageContent,
  SendMessageState,
} from '../sendMessageSlice';
import { Asset } from 'react-native-image-picker';
import { Message } from '@/types';
import { RootState } from '@/store';

const emptyState = sendMessageReducer(undefined, { type: '' });

const buildRootState = (sendMessage: Partial<SendMessageState>) =>
  ({ sendMessage }) as unknown as RootState;

describe('sendMessage reducer', () => {
  it('should return initial state', () => {
    expect(sendMessageReducer(undefined, { type: '' })).toEqual({
      emailDraft: {
        conversationId: null,
        sourceMessageId: null,
        to: '',
        cc: '',
        bcc: '',
        edited: [],
      },
      drafts: {},
      isPrivateMessage: false,
      attachments: [],
      attachmentsEpoch: 0,
      quoteMessage: null,
    });
  });

  describe('setMessageContent', () => {
    it('keeps a separate draft per conversation', () => {
      let state = sendMessageReducer(
        undefined,
        setMessageContent({ conversationId: 1, content: 'Draft A' }),
      );
      state = sendMessageReducer(
        state,
        setMessageContent({ conversationId: 2, content: 'Draft B' }),
      );
      state = sendMessageReducer(
        state,
        setMessageContent({ conversationId: 1, content: 'Draft A2' }),
      );

      expect(state.drafts).toEqual({ 1: 'Draft A2', 2: 'Draft B' });
    });

    it('drops the draft when the content is cleared', () => {
      const initialState: SendMessageState = {
        ...emptyState,
        drafts: { 1: 'Draft A', 2: 'Draft B' },
        isPrivateMessage: false,
        attachments: [],
        quoteMessage: null,
      };

      const state = sendMessageReducer(
        initialState,
        setMessageContent({ conversationId: 1, content: '' }),
      );

      expect(state.drafts).toEqual({ 2: 'Draft B' });
    });

    it('creates the drafts map when the persisted state predates it', () => {
      const persistedState = {
        messageContent: 'old global draft',
        isPrivateMessage: false,
        attachments: [],
        quoteMessage: null,
      } as unknown as SendMessageState;

      const state = sendMessageReducer(
        persistedState,
        setMessageContent({ conversationId: 3, content: 'Draft C' }),
      );

      expect(state.drafts).toEqual({ 3: 'Draft C' });
    });
  });

  describe('resetSentMessage', () => {
    it('clears only the sent conversation draft along with quote and attachments', () => {
      const initialState: SendMessageState = {
        ...emptyState,
        drafts: { 1: 'Draft A', 2: 'Draft B' },
        isPrivateMessage: false,
        attachments: [{ uri: 'file://photo.jpg' } as Asset],
        quoteMessage: { id: 10 } as Message,
      };

      const state = sendMessageReducer(initialState, resetSentMessage(1));

      expect(state.drafts).toEqual({ 2: 'Draft B' });
      expect(state.attachments).toEqual([]);
      expect(state.quoteMessage).toBeNull();
    });

    it('does not throw when the persisted state has no drafts map', () => {
      const persistedState = { attachments: [], quoteMessage: null } as unknown as SendMessageState;

      expect(() => sendMessageReducer(persistedState, resetSentMessage(1))).not.toThrow();
    });
  });

  describe('resetSendMessageState', () => {
    it('clears every draft, quote and attachment', () => {
      let state = sendMessageReducer(
        undefined,
        setMessageContent({ conversationId: 1, content: 'Draft A' }),
      );
      state = sendMessageReducer(state, setQuoteMessage({ id: 10 } as Message));
      state = sendMessageReducer(
        state,
        updateAttachments({ assets: [{ uri: 'file://photo.jpg' } as Asset], epoch: 0 }),
      );

      expect(sendMessageReducer(state, resetSendMessageState())).toEqual({
        ...sendMessageReducer(undefined, { type: '' }),
        attachmentsEpoch: 1,
      });
    });
  });

  describe('attachments', () => {
    const photo = (name: string) =>
      ({ uri: `file://${name}.jpg`, fileName: `${name}.jpg` }) as Asset;

    it('stages a single attachment, replacing the previous one', () => {
      let state = sendMessageReducer(
        undefined,
        updateAttachments({ assets: [photo('a')], epoch: 0 }),
      );
      state = sendMessageReducer(
        state,
        updateAttachments({ assets: [photo('b'), photo('c')], epoch: 0 }),
      );

      expect(state.attachments).toEqual([photo('b')]);
    });

    it('drops a pick that started before the attachments were discarded', () => {
      const epoch = emptyState.attachmentsEpoch;
      let state = sendMessageReducer(undefined, resetAttachments());
      state = sendMessageReducer(state, updateAttachments({ assets: [photo('late')], epoch }));
      expect(state.attachments).toEqual([]);

      state = sendMessageReducer(undefined, resetSentMessage(1));
      state = sendMessageReducer(state, updateAttachments({ assets: [photo('late')], epoch }));
      expect(state.attachments).toEqual([]);

      state = sendMessageReducer(undefined, resetSendMessageState());
      state = sendMessageReducer(state, updateAttachments({ assets: [photo('late')], epoch }));
      expect(state.attachments).toEqual([]);
    });
  });

  describe('email recipients', () => {
    const defaults = {
      conversationId: 1,
      sourceMessageId: 10,
      to: 'a@x.com',
      cc: 'c@x.com',
      bcc: '',
    };

    it('does not overwrite recipients the agent edited when a newer source message arrives', () => {
      let state = sendMessageReducer(undefined, applyEmailDraftDefaults(defaults));
      state = sendMessageReducer(state, updateEmailDraft({ conversationId: 1, to: 'mine@x.com' }));
      state = sendMessageReducer(
        state,
        applyEmailDraftDefaults({
          ...defaults,
          sourceMessageId: 11,
          to: 'other@x.com',
          cc: 'd@x.com',
        }),
      );

      expect(state.emailDraft).toMatchObject({
        sourceMessageId: 11,
        to: 'mine@x.com',
        cc: 'd@x.com',
      });
    });

    it('applies defaults again after the recipients are cleared by a send', () => {
      let state = sendMessageReducer(
        undefined,
        updateEmailDraft({ conversationId: 1, to: 'mine@x.com' }),
      );
      state = sendMessageReducer(state, clearEmailRecipients());
      state = sendMessageReducer(state, applyEmailDraftDefaults(defaults));

      expect(state.emailDraft.to).toBe('a@x.com');
    });
  });
});

describe('selectMessageContent', () => {
  it('returns the draft of the given conversation', () => {
    const state = buildRootState({ drafts: { 1: 'Draft A', 2: 'Draft B' } });

    expect(selectMessageContent(state, 1)).toBe('Draft A');
    expect(selectMessageContent(state, 2)).toBe('Draft B');
  });

  it('returns an empty string when the conversation has no draft', () => {
    expect(selectMessageContent(buildRootState({ drafts: { 1: 'Draft A' } }), 2)).toBe('');
  });

  it('returns an empty string when the persisted state predates drafts', () => {
    expect(selectMessageContent(buildRootState({}), 1)).toBe('');
  });
});

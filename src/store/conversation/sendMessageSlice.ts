import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { Asset } from 'react-native-image-picker';
import { Message } from '@/types';
import { RootState } from '@/store';

export type EmailDraft = {
  conversationId: number | null;
  sourceMessageId: number | null;
  to: string;
  cc: string;
  bcc: string;
  // Fields the agent typed in; recipient defaults derived from a message never overwrite them.
  edited: EmailRecipientField[];
};

type EmailRecipientField = 'to' | 'cc' | 'bcc';

const emptyEmailDraft: EmailDraft = {
  conversationId: null,
  sourceMessageId: null,
  to: '',
  cc: '',
  bcc: '',
  edited: [],
};

export interface SendMessageState {
  emailDraft: EmailDraft;
  // Keyed by conversation id
  drafts: Record<number, string>;
  isPrivateMessage: boolean;
  attachments: Asset[];
  // Bumped whenever the staged attachments are discarded, so a picker that was opened before
  // the discard cannot add its result to a different draft.
  attachmentsEpoch: number;
  quoteMessage: Message | null;
}

const initialState: SendMessageState = {
  emailDraft: emptyEmailDraft,
  drafts: {},
  isPrivateMessage: false,
  attachments: [],
  attachmentsEpoch: 0,
  quoteMessage: null,
};

const sendMessageSlice = createSlice({
  name: 'sendMessage',
  initialState,
  reducers: {
    applyEmailDraftDefaults: (
      state,
      action: PayloadAction<
        { conversationId: number; sourceMessageId: number } & Pick<EmailDraft, 'to' | 'cc' | 'bcc'>
      >,
    ) => {
      const { conversationId, sourceMessageId, ...defaults } = action.payload;
      const base =
        state.emailDraft.conversationId === conversationId
          ? state.emailDraft
          : { ...emptyEmailDraft, conversationId };
      const edited = base.edited ?? [];
      const next: EmailDraft = { ...base, edited, sourceMessageId };
      (['to', 'cc', 'bcc'] as const).forEach(field => {
        if (!edited.includes(field)) next[field] = defaults[field];
      });
      state.emailDraft = next;
    },
    updateEmailDraft: (
      state,
      action: PayloadAction<
        { conversationId: number } & Partial<Pick<EmailDraft, 'to' | 'cc' | 'bcc'>>
      >,
    ) => {
      const { conversationId, ...fields } = action.payload;
      const base =
        state.emailDraft.conversationId === conversationId
          ? state.emailDraft
          : { ...emptyEmailDraft, conversationId };
      const edited = new Set(base.edited ?? []);
      (Object.keys(fields) as EmailRecipientField[]).forEach(field => edited.add(field));
      state.emailDraft = { ...base, ...fields, edited: [...edited] };
    },
    clearEmailRecipients: state => {
      state.emailDraft = { ...state.emailDraft, to: '', cc: '', bcc: '', edited: [] };
    },
    setMessageContent: (
      state,
      action: PayloadAction<{ conversationId: number; content: string }>,
    ) => {
      const { conversationId, content } = action.payload;
      // Persisted state may lack drafts
      if (!state.drafts) {
        state.drafts = {};
      }
      if (content) {
        state.drafts[conversationId] = content;
      } else {
        delete state.drafts[conversationId];
      }
    },
    togglePrivateMessage: (state, action: PayloadAction<boolean>) => {
      state.isPrivateMessage = action.payload;
    },
    // The send path uploads one attachment, so a new pick replaces the staged one. A pick started
    // before the attachments were last discarded belongs to another draft and is dropped.
    updateAttachments: (state, action: PayloadAction<{ assets: Asset[]; epoch: number }>) => {
      const { assets, epoch } = action.payload;
      if (epoch !== (state.attachmentsEpoch ?? 0) || assets.length === 0) return;
      state.attachments = assets.slice(0, 1);
    },
    deleteAttachment: (state, action: PayloadAction<number>) => {
      state.attachments.splice(action.payload, 1);
    },
    resetAttachments: state => {
      state.attachments = [];
      state.attachmentsEpoch = (state.attachmentsEpoch ?? 0) + 1;
    },
    setQuoteMessage: (state, action: PayloadAction<Message | null>) => {
      state.quoteMessage = action.payload;
    },
    resetSentMessage: (state, action: PayloadAction<number>) => {
      state.attachments = [];
      state.attachmentsEpoch = (state.attachmentsEpoch ?? 0) + 1;
      state.quoteMessage = null;
      if (state.drafts) {
        delete state.drafts[action.payload];
      }
    },
    resetSendMessageState: state => ({
      ...initialState,
      attachmentsEpoch: (state.attachmentsEpoch ?? 0) + 1,
    }),
  },
});

export const selectEmailDraft = (state: RootState) =>
  state.sendMessage.emailDraft ?? emptyEmailDraft;
export const selectMessageContent = (state: RootState, conversationId: number) =>
  state.sendMessage.drafts?.[conversationId] ?? '';
export const selectIsPrivateMessage = (state: RootState) => state.sendMessage.isPrivateMessage;
export const selectAttachments = (state: RootState) => state.sendMessage.attachments;
export const selectAttachmentsEpoch = (state: RootState) => state.sendMessage.attachmentsEpoch ?? 0;
export const selectQuoteMessage = (state: RootState) => state.sendMessage.quoteMessage;

export const {
  applyEmailDraftDefaults,
  updateEmailDraft,
  clearEmailRecipients,
  setMessageContent,
  togglePrivateMessage,
  updateAttachments,
  deleteAttachment,
  resetAttachments,
  setQuoteMessage,
  resetSentMessage,
  resetSendMessageState,
} = sendMessageSlice.actions;

export default sendMessageSlice.reducer;

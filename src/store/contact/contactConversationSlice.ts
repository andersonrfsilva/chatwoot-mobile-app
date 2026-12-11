import { createSlice } from '@reduxjs/toolkit';
import { RootState } from '@/store';
import { contactConversationActions } from './contactConversationActions';
import { Conversation } from '@/types';
interface ContactConversationState {
  records: { [key: number]: Conversation[] };
  failed: { [key: number]: boolean };
}

const initialState: ContactConversationState = {
  records: {},
  failed: {},
};

const contactConversationSlice = createSlice({
  name: 'contactConversation',
  initialState,
  reducers: {
    clearContactConversations: state => {
      state.records = {};
    },
  },
  extraReducers: builder => {
    builder
      .addCase(contactConversationActions.getContactConversations.pending, (state, action) => {
        // Persisted state from builds before `failed` existed rehydrates without it.
        state.failed ??= {};
        delete state.failed[action.meta.arg.contactId];
      })
      .addCase(contactConversationActions.getContactConversations.fulfilled, (state, action) => {
        const { contactId, conversations } = action.payload;
        state.records[contactId] = conversations;
        state.failed ??= {};
        delete state.failed[contactId];
      })
      .addCase(contactConversationActions.getContactConversations.rejected, (state, action) => {
        // Keep any previously loaded history; only flag the failure.
        state.failed ??= {};
        state.failed[action.meta.arg.contactId] = true;
      });
  },
});

export const { clearContactConversations } = contactConversationSlice.actions;

export const selectContactConversations = (state: RootState) => state.contactConversations.records;

export const selectContactConversationsByContactId = (contactId: number) => (state: RootState) =>
  state.contactConversations.records[contactId] || [];

export const selectHasLoadedContactConversations = (contactId: number) => (state: RootState) =>
  state.contactConversations.records[contactId] !== undefined;

export const selectHasFailedContactConversations = (contactId: number) => (state: RootState) =>
  state.contactConversations.failed?.[contactId] === true;

export default contactConversationSlice.reducer;

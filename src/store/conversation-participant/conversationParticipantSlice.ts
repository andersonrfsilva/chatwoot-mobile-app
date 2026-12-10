import { createEntityAdapter, createSlice } from '@reduxjs/toolkit';
import type { Agent } from '@/types';
import { conversationParticipantActions } from './conversationParticipantActions';

export interface ConversationParticipantState {
  records: { [key: number]: Agent[] };
  uiFlags: {
    loading: boolean;
    updating: boolean;
  };
  // An update replaces the whole participant set, so reads that began before an accepted write
  // must not overwrite it, and a conversation takes one write at a time.
  writeVersions: { [key: number]: number };
  pendingWrites: { [key: number]: boolean };
  indexStartVersions: { [requestId: string]: number };
}

const conversationParticipantAdapter = createEntityAdapter();

const initialState: ConversationParticipantState = conversationParticipantAdapter.getInitialState({
  uiFlags: {
    loading: false,
    updating: false,
  },
  records: {},
  writeVersions: {},
  pendingWrites: {},
  indexStartVersions: {},
});

const conversationParticipantSlice = createSlice({
  name: 'conversationParticipants',
  initialState,
  reducers: {
    clearAllParticipants: state => {
      state.records = {};
    },
  },
  extraReducers: builder => {
    builder
      .addCase(conversationParticipantActions.index.pending, (state, action) => {
        state.uiFlags.loading = true;
        state.indexStartVersions[action.meta.requestId] =
          state.writeVersions[action.meta.arg.conversationId] ?? 0;
      })
      .addCase(conversationParticipantActions.index.fulfilled, (state, action) => {
        const { participants, conversationId } = action.payload;
        const startVersion = state.indexStartVersions[action.meta.requestId];
        delete state.indexStartVersions[action.meta.requestId];
        const isStale =
          state.pendingWrites[conversationId] ||
          startVersion !== (state.writeVersions[conversationId] ?? 0);
        if (!isStale) state.records[conversationId] = participants;
        state.uiFlags.loading = false;
      })
      .addCase(conversationParticipantActions.index.rejected, (state, action) => {
        delete state.indexStartVersions[action.meta.requestId];
        state.uiFlags.loading = false;
      })
      .addCase(conversationParticipantActions.update.pending, (state, action) => {
        state.pendingWrites[action.meta.arg.conversationId] = true;
        state.uiFlags.updating = true;
      })
      .addCase(conversationParticipantActions.update.fulfilled, (state, action) => {
        const { participants, conversationId } = action.payload;
        state.records[conversationId] = participants;
        state.writeVersions[conversationId] = (state.writeVersions[conversationId] ?? 0) + 1;
        delete state.pendingWrites[conversationId];
        state.uiFlags.updating = Object.keys(state.pendingWrites).length > 0;
      })
      .addCase(conversationParticipantActions.update.rejected, (state, action) => {
        // A write skipped by the gate never started, so the one in flight keeps its flag.
        if (action.meta.condition) return;
        delete state.pendingWrites[action.meta.arg.conversationId];
        state.uiFlags.updating = Object.keys(state.pendingWrites).length > 0;
      });
  },
});

export const { clearAllParticipants } = conversationParticipantSlice.actions;

export default conversationParticipantSlice.reducer;

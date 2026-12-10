import { createAsyncThunk } from '@reduxjs/toolkit';
import { ContactService } from './contactService';

import { ContactLabelsPayload } from './contactTypes';
import { updateContact } from './contactSlice';

export const contactActions = {
  getContactLabels: createAsyncThunk<
    {
      contactId: number;
      labels: string[];
    },
    ContactLabelsPayload
  >('contact/getContactLabels', async (payload, { rejectWithValue }) => {
    try {
      const response = await ContactService.getContactLabels(payload);
      const { payload: labels } = response;
      return { contactId: payload.contactId, labels };
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      return rejectWithValue(message);
    }
  }),
  // Re-reads a contact so attributes changed server-side show up; the contact reducers
  // propagate it to the conversations that embed it.
  refreshContact: createAsyncThunk<void, number>(
    'contact/refreshContact',
    async (contactId, { dispatch }) => {
      try {
        dispatch(updateContact(await ContactService.getContact(contactId)));
      } catch {
        // Best effort: the cached roster stays in use.
      }
    },
  ),
};

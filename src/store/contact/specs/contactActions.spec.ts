import { contactActions } from '../contactActions';
import { ContactService } from '../contactService';
import { updateContact } from '../contactSlice';
import { mockContactLabelsResponse } from './contactMockData';

jest.mock('@/i18n', () => ({
  t: (key: string) => key,
}));

jest.mock('@/utils/toastUtils', () => ({
  showToast: jest.fn(),
}));

jest.mock('../contactService', () => ({
  ContactService: {
    getContactLabels: jest.fn(),
    getContact: jest.fn(),
  },
}));

describe('contactActions', () => {
  it('should return the getContactLabels action', async () => {
    (ContactService.getContactLabels as jest.Mock).mockResolvedValue(mockContactLabelsResponse);
    const dispatch = jest.fn();
    const getState = jest.fn();
    const payload = { contactId: 1 };

    await contactActions.getContactLabels(payload)(dispatch, getState, undefined);
    expect(ContactService.getContactLabels).toHaveBeenCalledWith(payload);
  });

  it('refreshContact stores the fetched contact and swallows failures', async () => {
    const contact = { id: 5, customAttributes: {} };
    (ContactService.getContact as jest.Mock).mockResolvedValueOnce(contact);
    const dispatch = jest.fn();
    await contactActions.refreshContact(5)(dispatch, jest.fn(), undefined);
    expect(dispatch).toHaveBeenCalledWith(updateContact(contact as never));

    (ContactService.getContact as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    const failing = jest.fn();
    await contactActions.refreshContact(5)(failing, jest.fn(), undefined);
    expect(failing).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'contact/updateContact' }),
    );
  });
});

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import ContactDetailsScreen from '../ContactDetailsScreen';

const mockDispatch = jest.fn();
const mockGetLabels = jest.fn((payload: unknown) => ({ type: 'labels', payload }));
const mockGetConversations = jest.fn((payload: unknown) => ({ type: 'conversations', payload }));
let mockConversation: { meta: { sender: { id: number } } } | null = null;
let mockAccountId = 1;

jest.mock('@/navigation/split/FullScreenPage', () => ({
  FullScreenPage: () => null,
}));
jest.mock('@/svg-icons', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/components-next', () => ({ AttributeList: () => null }));
jest.mock('../components', () => ({
  ContactDetailsScreenHeader: () => null,
  ContactBasicActions: () => null,
  ContactMetaInformation: () => null,
  ContactLabelActions: () => null,
  ContactPreviousConversations: () => null,
}));
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
jest.mock('@/constants', () => ({ TAB_BAR_HEIGHT: 0 }));
jest.mock('@/utils', () => ({ IOS_DESIGN: false }));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/navigation/split/SplitViewContext', () => ({ useIsInContactPane: () => false }));
jest.mock('@/navigation/tabs/AppTabs', () => ({}));
jest.mock('react-native-reanimated', () => {
  const { View, ScrollView } = jest.requireActual('react-native');
  return { __esModule: true, default: { View, ScrollView } };
});
jest.mock('camelcase', () => (s: string) => s);
jest.mock('@/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: () => unknown) => selector(),
}));
jest.mock('@/store/conversation/conversationSelectors', () => ({
  selectConversationById: () => mockConversation,
}));
jest.mock('@/store/auth/authSelectors', () => ({
  selectCurrentUserAccountId: () => mockAccountId,
}));
jest.mock('@/store/contact/contactSelectors', () => ({ selectContactById: () => null }));
jest.mock('@/store/contact/contactLabelSlice', () => ({
  selectContactLabelsByContactId: () => () => [],
}));
jest.mock('@/store/custom-attribute/customAttributeSlice', () => ({
  getContactCustomAttributes: () => [],
}));
jest.mock('@/store/contact/contactLabelActions', () => ({
  contactLabelActions: { getContactLabels: (p: unknown) => mockGetLabels(p) },
}));
jest.mock('@/store/contact/contactConversationActions', () => ({
  contactConversationActions: { getContactConversations: (p: unknown) => mockGetConversations(p) },
}));

const element = (conversationId: number, contactId?: number) => {
  const props = {
    route: { key: 'k', name: 'ContactDetails', params: { conversationId, contactId } },
    navigation: {},
  } as unknown as React.ComponentProps<typeof ContactDetailsScreen>;
  return <ContactDetailsScreen {...props} />;
};

describe('ContactDetailsScreen contact data fetch', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockConversation = null;
    mockAccountId = 1;
  });

  it('fetches once the contact id resolves after mount', () => {
    let view!: TestRenderer.ReactTestRenderer;
    act(() => {
      view = TestRenderer.create(element(5));
    });
    expect(mockGetLabels).not.toHaveBeenCalled();

    mockConversation = { meta: { sender: { id: 42 } } };
    act(() => view.update(element(5)));
    expect(mockGetLabels).toHaveBeenCalledWith({ contactId: 42 });
    expect(mockGetConversations).toHaveBeenCalledWith({ contactId: 42 });
  });

  it('refetches when a reused pane receives another contact, but not on a plain rerender', () => {
    let view!: TestRenderer.ReactTestRenderer;
    act(() => {
      view = TestRenderer.create(element(5, 10));
    });
    act(() => view.update(element(5, 10)));
    expect(mockGetConversations).toHaveBeenCalledTimes(1);

    act(() => view.update(element(6, 11)));
    expect(mockGetConversations).toHaveBeenLastCalledWith({ contactId: 11 });
    expect(mockGetConversations).toHaveBeenCalledTimes(2);
  });
});

import React from 'react';
import { ActivityIndicator } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { ContactPreviousConversations } from '../ContactPreviousConversations';
import { PreviousConversationItem } from '../PreviousConversationItem';
import type { Conversation } from '@/types';

let mockRecords: Record<number, Conversation[]> = {};
let mockFailed: Record<number, boolean> = {};
const mockDispatch = jest.fn();
const mockGetContactConversations = jest.fn((payload: unknown) => ({ type: 'get', payload }));

jest.mock('react-native-reanimated', () => {
  const { View, Text } = jest.requireActual('react-native');
  return { __esModule: true, default: { View, Text } };
});
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
jest.mock('@/hooks', () => ({
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector({ contactConversations: { records: mockRecords, failed: mockFailed } }),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('@/store/contact/contactConversationActions', () => ({
  contactConversationActions: {
    getContactConversations: (payload: unknown) => mockGetContactConversations(payload),
  },
}));
jest.mock('@/navigation/split/SplitViewContext', () => ({ useIsInDetailPane: () => false }));
jest.mock('@/utils', () => ({
  IOS_DESIGN: false,
  getLastMessage: ({ messages }: { messages: unknown[] }) => messages[0] ?? null,
}));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('../PreviousConversationItem', () => ({
  PreviousConversationItem: 'PreviousConversationItem',
}));

const conversation = (id: number, hasMessage = true) =>
  ({ id, messages: hasMessage ? [{ id: id * 10 }] : [] }) as unknown as Conversation;

const retryButtons = (root: TestRenderer.ReactTestInstance) =>
  root.findAll(
    node => node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function',
  );

const render = () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <ContactPreviousConversations contactId={218} currentConversationId={230} />,
    );
  });
  return renderer.root;
};

describe('ContactPreviousConversations', () => {
  beforeEach(() => {
    mockFailed = {};
    mockDispatch.mockClear();
  });

  it('shows an error with retry, not the empty state, when the first fetch failed', () => {
    mockRecords = {};
    mockFailed = { 218: true };
    const root = render();
    expect(root.findAllByType(ActivityIndicator)).toHaveLength(0);
    expect(root.findAllByProps({ children: 'CONTACT_CONVERSATIONS.EMPTY' })).toHaveLength(0);
    act(() => retryButtons(root)[0].props.onPress());
    expect(mockGetContactConversations).toHaveBeenCalledWith({ contactId: 218 });
    expect(mockDispatch).toHaveBeenCalledTimes(1);
  });

  it('keeps previously loaded history visible when a refresh failed', () => {
    mockRecords = { 218: [conversation(229)] };
    mockFailed = { 218: true };
    const root = render();
    expect(root.findAllByType(PreviousConversationItem)).toHaveLength(1);
    expect(retryButtons(root)).toHaveLength(1);
  });

  it('shows a loader until the contact conversations are fetched', () => {
    mockRecords = {};
    const root = render();
    expect(root.findAllByType(ActivityIndicator)).toHaveLength(1);
  });

  it('lists other conversations with messages, excluding the open one', () => {
    mockRecords = { 218: [conversation(230), conversation(229), conversation(228, false)] };
    const items = render().findAllByType(PreviousConversationItem);
    expect(items.map(item => item.props.conversation.id)).toEqual([229]);
    expect(items[0].props.contactId).toBe(218);
  });

  it('shows the empty state when only the open conversation exists', () => {
    mockRecords = { 218: [conversation(230)] };
    const root = render();
    expect(root.findAllByType(PreviousConversationItem)).toHaveLength(0);
    expect(root.findByProps({ children: 'CONTACT_CONVERSATIONS.EMPTY' })).toBeTruthy();
  });
});

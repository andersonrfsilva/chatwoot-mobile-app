import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { InboxTabBadge } from '../BottomTabBar';

let mockUnread = 0;
jest.mock('@/hooks', () => ({
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector({ notifications: { unreadCount: mockUnread } }),
}));
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
jest.mock('@react-native-community/blur', () => ({ BlurView: 'BlurView' }));
jest.mock('expo-glass-effect', () => ({ isLiquidGlassAvailable: () => false }));
jest.mock('react-native-reanimated', () => {
  const { View, Text } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: { View, Text },
    interpolate: jest.fn(),
    useAnimatedStyle: () => ({}),
    useDerivedValue: jest.fn(),
    withSpring: jest.fn(),
  };
});
jest.mock('@/store/conversation/conversationHeaderSlice', () => ({
  selectCurrentState: jest.fn(),
}));
jest.mock('@/svg-icons', () => ({}));
jest.mock('@/utils', () => ({}));
jest.mock('../CapsuleFill', () => ({ CapsuleFill: 'CapsuleFill' }));
jest.mock('../SideToolbarSlot', () => ({ SideToolbarSlot: 'SideToolbarSlot' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));

const text = (count: number) => {
  mockUnread = count;
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<InboxTabBadge />);
  });
  return renderer.toJSON() === null ? null : JSON.stringify(renderer.toJSON());
};

test('shows the store unread count on the Inbox tab and hides it at zero', () => {
  expect(text(0)).toBeNull();
  expect(text(7)).toContain('"7"');
  expect(text(120)).toContain('99+');
});

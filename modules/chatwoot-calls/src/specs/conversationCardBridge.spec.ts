import { Platform } from 'react-native';

import {
  clearConversationCardSession,
  pruneConversationCard,
  setConversationCardSession,
  snapshotConversationCard,
} from '..';
import native from '../ChatwootCallsModule';

jest.mock('react-native-device-info', () => ({ isEmulatorSync: () => false }));
jest.mock('../ChatwootCallsModule', () => ({
  __esModule: true,
  default: {
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    setConversationCardSession: jest.fn(),
    clearConversationCardSession: jest.fn(),
    snapshotConversationCard: jest.fn(),
    pruneConversationCard: jest.fn(),
  },
}));

const mockNative = native as unknown as Record<string, jest.Mock>;
const boom = () => {
  throw new Error('native failure');
};

beforeEach(() => {
  Platform.OS = 'android';
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  Object.values(mockNative).forEach(fn => fn.mockReset?.());
});
afterEach(() => jest.restoreAllMocks());

test('a native failure while clearing the card session does not escape to the caller', () => {
  mockNative.clearConversationCardSession.mockImplementation(boom);
  expect(() => clearConversationCardSession()).not.toThrow();
});

test('a native failure while setting the card session reports false instead of throwing', () => {
  mockNative.setConversationCardSession.mockImplementation(boom);
  expect(setConversationCardSession('https://x.test', 'u1')).toBe(false);
});

test('native failures in snapshot and prune degrade to empty results', () => {
  mockNative.snapshotConversationCard.mockImplementation(boom);
  mockNative.pruneConversationCard.mockImplementation(boom);
  expect(snapshotConversationCard('o', 'r', '1', '2')).toEqual([]);
  expect(() => pruneConversationCard('o', 'r', '1', '2', ['a'], 1)).not.toThrow();
});

import actionCable from '../actionCable';

const mockDispatch = jest.fn();

jest.mock('@/store', () => ({
  store: { dispatch: (...args: unknown[]) => mockDispatch(...args), getState: () => ({}) },
}));
jest.mock('@kesha-antonov/react-native-action-cable', () => ({
  ActionCable: {
    createConsumer: () => ({
      disconnect: jest.fn(),
      ensureActiveConnection: jest.fn(),
      subscriptions: { create: () => ({}) },
    }),
  },
  Cable: jest.fn().mockImplementation(() => ({
    setChannel: () => ({ on: jest.fn(), perform: jest.fn() }),
  })),
}));

const typing = (conversationId: number, userId: number) =>
  ({
    account_id: 1,
    conversation: { id: conversationId },
    user: { id: userId, type: 'contact' },
  }) as never;

const removedUsers = () =>
  mockDispatch.mock.calls
    .map(([action]) => action)
    .filter(action => action.type === 'conversationTyping/removeTypingUser')
    .map(action => `${action.payload.conversationId}:${action.payload.user.id}`);

describe('ActionCable typing expiry', () => {
  beforeEach(() => {
    mockDispatch.mockClear();
    jest.useFakeTimers();
  });
  afterEach(() => jest.useRealTimers());

  it('expires each typist on its own timer', () => {
    const connector = actionCable.init({
      pubSubToken: 't',
      webSocketUrl: 'wss://example.test',
      accountId: 1,
      userId: 1,
    });
    connector.onTypingOn(typing(5, 1));
    connector.onTypingOn(typing(5, 2));
    connector.onTypingOff(typing(5, 1));
    mockDispatch.mockClear();

    jest.advanceTimersByTime(30000);

    expect(removedUsers()).toEqual(['5:2']);
    actionCable.disconnect(connector);
  });

  it('does not dispatch typing expiry from a retired connector', () => {
    const connector = actionCable.init({
      pubSubToken: 't',
      webSocketUrl: 'wss://example.test',
      accountId: 1,
      userId: 1,
    });
    connector.onTypingOn(typing(5, 1));
    actionCable.disconnect(connector);
    mockDispatch.mockClear();

    jest.advanceTimersByTime(30000);

    expect(removedUsers()).toEqual([]);
  });
});

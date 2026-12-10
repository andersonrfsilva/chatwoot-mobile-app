import { AudioStatus, startPlayer, stopPlayer, type Callback } from '../AudioManager';

type Deferred = { resolve: (value?: unknown) => void; reject: (error: Error) => void };

const mockPlayers: MockPlayer[] = [];
class MockPlayer {
  start: Deferred | undefined;
  startPlayer = jest.fn(
    () =>
      new Promise((resolve, reject) => {
        this.start = { resolve, reject };
      }),
  );
  stopPlayer = jest.fn(() => Promise.resolve());
  pausePlayer = jest.fn(() => Promise.resolve());
  resumePlayer = jest.fn(() => Promise.resolve());
  seekToPlayer = jest.fn(() => Promise.resolve());
  addPlayBackListener = jest.fn();
  removePlayBackListener = jest.fn();
  constructor() {
    mockPlayers.push(this);
  }
}
jest.mock('react-native-audio-recorder-player', () => ({
  __esModule: true,
  default: function Player() {
    return new MockPlayer();
  },
}));

const statuses = (cb: jest.Mock) => cb.mock.calls.map(([event]) => event.status);
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

beforeEach(async () => {
  await stopPlayer();
  mockPlayers.length = 0;
});

test('stopping on behalf of a row that does not own playback leaves the current audio playing', async () => {
  const owner = jest.fn() as unknown as Callback;
  const other = jest.fn() as unknown as Callback;
  const started = startPlayer('a.m4a', owner);
  await tick();
  mockPlayers[0].start?.resolve();
  expect(await started).toBe(true);

  expect(await stopPlayer(other)).toBe(false);
  expect(mockPlayers[0].stopPlayer).not.toHaveBeenCalled();
  expect(statuses(owner as jest.Mock)).not.toContain(AudioStatus.STOPPED);

  expect(await stopPlayer(owner)).toBe(true);
  expect(mockPlayers[0].stopPlayer).toHaveBeenCalledTimes(1);
  expect(statuses(owner as jest.Mock)).toContain(AudioStatus.STOPPED);
});

test('a start superseded by a stop never reports started and releases its player', async () => {
  const owner = jest.fn();
  const started = startPlayer('a.m4a', owner);
  await tick();
  await stopPlayer(owner);
  mockPlayers[0].start?.resolve();

  expect(await started).toBe(false);
  expect(statuses(owner)).not.toContain(AudioStatus.STARTED);
  expect(mockPlayers[0].addPlayBackListener).not.toHaveBeenCalled();
});

test('a failed native start rejects so the caller can settle, and a retry still works', async () => {
  const first = startPlayer('a.m4a', jest.fn());
  await tick();
  mockPlayers[0].start?.reject(new Error('decoder'));
  await expect(first).rejects.toThrow('decoder');

  const retry = jest.fn();
  const second = startPlayer('a.m4a', retry);
  await tick();
  mockPlayers[1].start?.resolve();
  expect(await second).toBe(true);
  expect(statuses(retry)).toContain(AudioStatus.STARTED);
});

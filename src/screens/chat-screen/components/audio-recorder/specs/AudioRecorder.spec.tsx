import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Alert, PermissionsAndroid, Platform } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { AudioRecorder } from '../AudioRecorder';

const { recorder: mockRecorder } = jest.requireMock('react-native-audio-recorder-player') as {
  recorder: Record<string, jest.Mock>;
};

const mockSetOpen = jest.fn();
jest.mock('react-native-audio-recorder-player', () => {
  const recorder = {
    addRecordBackListener: jest.fn(),
    removeRecordBackListener: jest.fn(),
    startRecorder: jest.fn(),
    stopRecorder: jest.fn(),
    pauseRecorder: jest.fn(),
    resumeRecorder: jest.fn(),
  };
  return {
    __esModule: true,
    default: function Player() {
      return recorder;
    },
    AVEncodingOption: { aac: 'aac' },
    recorder,
  };
});
jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: { fs: { dirs: { CacheDir: '/cache' }, stat: jest.fn() } },
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('react-native-reanimated', () => {
  const { View, Text } = jest.requireActual('react-native');
  const chain: object = new Proxy(() => chain, { get: () => () => chain });
  return {
    __esModule: true,
    default: { View, Text },
    SlideInDown: chain,
    SlideOutDown: chain,
  };
});
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
jest.mock('@/constants', () => ({ TEXT_INPUT_CONTAINER_HEIGHT: 50 }));
jest.mock('@/context', () => ({
  useChatWindowContext: () => ({ setIsVoiceRecorderOpen: mockSetOpen }),
  useContainerWidth: () => 400,
}));
jest.mock('@/svg-icons', () => ({ SendIcon: () => null, Trash: () => null }));
jest.mock('@/components-next', () => ({ Icon: () => null }));
jest.mock('../../message-components', () => ({ PauseIcon: () => null, PlayIcon: () => null }));
jest.mock('@/hooks', () => ({
  useAppDispatch: () => jest.fn(),
  useAppSelector: () => [],
}));
jest.mock('@/store/conversation/localRecordedAudioCacheSlice', () => ({
  addNewCachePath: (path: string) => ({ type: 'add', payload: path }),
  selectLocalRecordedAudioCacheFilePaths: () => [],
}));
jest.mock('@/utils/audioConverter', () => ({ convertAacToWav: jest.fn() }));
jest.mock('@/navigation/split/usePaneRightInset', () => ({ usePaneRightInset: () => 0 }));

type Pressable = { props: { onPress: () => void; disabled?: boolean } };

const flush = () => act(async () => new Promise<void>(resolve => setImmediate(resolve)));
const mount = (onRecordingComplete = jest.fn()) => {
  let view!: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(
      <AudioRecorder onRecordingComplete={onRecordingComplete} audioFormat="audio/m4a" />,
    );
  });
  return { view, onRecordingComplete };
};
const buttons = (view: TestRenderer.ReactTestRenderer) =>
  view.root.findAll(
    (node: { props: { onPress?: unknown } }) => typeof node.props.onPress === 'function',
  ) as unknown as Pressable[];

let resolvePermission: (result: string) => void;

beforeEach(async () => {
  jest.clearAllMocks();
  Platform.OS = 'android';
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest
    .spyOn(PermissionsAndroid, 'request')
    .mockImplementation(
      () => new Promise(resolve => (resolvePermission = resolve as (result: string) => void)),
    );
  mockRecorder.startRecorder.mockResolvedValue('/cache/audio-0.aac');
  mockRecorder.stopRecorder.mockResolvedValue('/cache/audio-0.aac');
  (ReactNativeBlobUtil.fs.stat as jest.Mock).mockResolvedValue({ size: 10 });
  // Let any queued recorder work from a previous test drain.
  await flush();
});

test('leaving before the permission answer never starts a recording', async () => {
  const { view } = mount();
  act(() => view.unmount());
  resolvePermission(PermissionsAndroid.RESULTS.GRANTED);
  await flush();
  expect(mockRecorder.startRecorder).not.toHaveBeenCalled();
  expect(mockRecorder.addRecordBackListener).not.toHaveBeenCalled();
});

test('leaving while recording stops the recorder and detaches the listener', async () => {
  const { view } = mount();
  resolvePermission(PermissionsAndroid.RESULTS.GRANTED);
  await flush();
  expect(mockRecorder.startRecorder).toHaveBeenCalledTimes(1);
  act(() => view.unmount());
  await flush();
  expect(mockRecorder.stopRecorder).toHaveBeenCalledTimes(1);
  expect(mockRecorder.removeRecordBackListener).toHaveBeenCalled();
});

test('denied permission leaves recorder mode', async () => {
  mount();
  resolvePermission(PermissionsAndroid.RESULTS.DENIED);
  await flush();
  expect(mockSetOpen).toHaveBeenCalledWith(false);
  expect(mockRecorder.startRecorder).not.toHaveBeenCalled();
});

test('a conversion that finishes after leaving does not send', async () => {
  const { view, onRecordingComplete } = mount();
  resolvePermission(PermissionsAndroid.RESULTS.GRANTED);
  await flush();
  let finishStat!: (stats: { size: number }) => void;
  (ReactNativeBlobUtil.fs.stat as jest.Mock).mockReturnValue(
    new Promise(resolve => (finishStat = resolve)),
  );

  const [, , send] = buttons(view);
  act(() => {
    send.props.onPress();
  });
  await flush();
  act(() => view.unmount());
  finishStat({ size: 10 });
  await flush();
  expect(onRecordingComplete).not.toHaveBeenCalled();
  // The send already stopped the recorder; teardown must not stop it a second time.
  expect(mockRecorder.stopRecorder).toHaveBeenCalledTimes(1);
});

test('discard is ignored while a send is in flight', async () => {
  const { view } = mount();
  resolvePermission(PermissionsAndroid.RESULTS.GRANTED);
  await flush();
  (ReactNativeBlobUtil.fs.stat as jest.Mock).mockReturnValue(new Promise(() => {}));
  const [trash, , send] = buttons(view);
  act(() => {
    send.props.onPress();
  });
  await flush();
  act(() => {
    trash.props.onPress();
  });
  await flush();
  expect(mockRecorder.stopRecorder).toHaveBeenCalledTimes(1);
  expect(mockSetOpen).not.toHaveBeenCalled();
});

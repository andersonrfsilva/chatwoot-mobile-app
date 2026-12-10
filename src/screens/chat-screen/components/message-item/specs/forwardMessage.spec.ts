import ReactNativeBlobUtil from 'react-native-blob-util';
import { buildForwardPayloads, canForwardMessage, forwardMessage } from '../forwardMessage';
import type { Message } from '@/types';

jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: { config: jest.fn(), fs: { unlink: jest.fn(() => Promise.resolve()) } },
}));

const sender = { id: 7, thumbnail: '' };
const attachment = (n: number) => ({
  id: n,
  fileType: 'image',
  dataUrl: `https://x.test/files/pic%20${n}.png?sig=1`,
  contentType: 'image/png',
  fallbackTitle: `fb${n}`,
});
const msg = (over: Partial<Message> = {}) =>
  ({ id: 5, content: 'hi', attachments: [], private: false, messageType: 1, ...over }) as Message;

const mockFetch = (status = 200) =>
  (ReactNativeBlobUtil.config as jest.Mock).mockReturnValue({
    fetch: jest.fn().mockResolvedValue({
      info: () => ({ status }),
      path: () => '/cache/a.png',
      flush: jest.fn(),
    }),
  });

const dispatchWith = (fail = false) =>
  jest.fn(() => ({
    unwrap: () => (fail ? Promise.reject(new Error('boom')) : Promise.resolve({})),
  }));

beforeEach(() => jest.clearAllMocks());

test('text-only payload is a public message with the content as-is', () => {
  expect(buildForwardPayloads(msg(), 9, sender, [])).toEqual([
    { conversationId: 9, private: false, sender, message: 'hi' },
  ]);
});

test('caption goes only with the first of several files', () => {
  const files = [1, 2].map(n => ({ uri: `file:///${n}`, type: 'image/png', fileName: `${n}.png` }));
  const payloads = buildForwardPayloads(msg(), 9, sender, files);
  expect(payloads.map(p => [p.message, p.file?.uri])).toEqual([
    ['hi', 'file:///1'],
    ['', 'file:///2'],
  ]);
});

test('private, deleted, activity and unpersisted messages cannot be forwarded', () => {
  expect(canForwardMessage(msg())).toBe(true);
  expect(canForwardMessage(msg({ private: true }))).toBe(false);
  expect(canForwardMessage(msg({ contentAttributes: { deleted: true } as never }))).toBe(false);
  expect(canForwardMessage(msg({ messageType: 2 }))).toBe(false);
  expect(canForwardMessage(msg({ id: 'abc' as never }))).toBe(false);
  expect(canForwardMessage(msg({ content: '', attachments: [] }))).toBe(false);
});

test('attachment is downloaded, sent as a file and the cache is cleaned', async () => {
  mockFetch();
  const dispatch = dispatchWith();
  const ok = await forwardMessage(
    dispatch as never,
    msg({ attachments: [attachment(1)] as never }),
    9,
    sender,
  );
  expect(ok).toBe(true);
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(ReactNativeBlobUtil.fs.unlink).toHaveBeenCalledWith('/cache/a.png');
});

test('failed download or send reports failure', async () => {
  mockFetch(404);
  expect(
    await forwardMessage(
      dispatchWith() as never,
      msg({ attachments: [attachment(1)] as never }),
      9,
      sender,
    ),
  ).toBe(false);
  expect(await forwardMessage(dispatchWith(true) as never, msg(), 9, sender)).toBe(false);
});

test('a failed send keeps its file for Retry and cleans the files never sent', async () => {
  let n = 0;
  (ReactNativeBlobUtil.config as jest.Mock).mockReturnValue({
    fetch: jest.fn(() => {
      n += 1;
      const path = `/cache/${n}.png`;
      return Promise.resolve({ info: () => ({ status: 200 }), path: () => path, flush: jest.fn() });
    }),
  });
  const ok = await forwardMessage(
    dispatchWith(true) as never,
    msg({ attachments: [attachment(1), attachment(2)] as never }),
    9,
    sender,
  );
  expect(ok).toBe(false);
  expect(ReactNativeBlobUtil.fs.unlink).not.toHaveBeenCalledWith('/cache/1.png');
  expect(ReactNativeBlobUtil.fs.unlink).toHaveBeenCalledWith('/cache/2.png');
});

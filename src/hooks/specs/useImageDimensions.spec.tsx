import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Image as RNImage } from 'react-native';
import { loadImageDimensions, useImageDimensions } from '../useImageDimensions';

type SizeCallback = (width: number, height: number) => void;
let mockCallbacks: Record<string, SizeCallback> = {};
let getSize: jest.SpyInstance;

beforeEach(() => {
  mockCallbacks = {};
  getSize = jest.spyOn(RNImage, 'getSize').mockImplementation(((uri: string, ok: SizeCallback) => {
    mockCallbacks[uri] = ok;
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

const flush = () => act(async () => {});

const mount = (uri: string, onStyle: (style: { width: number; height: number }) => void) => {
  const Probe = ({ src }: { src: string }) => {
    onStyle(useImageDimensions(src, 300, 360));
    return null;
  };
  let view!: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(<Probe src={uri} />);
  });
  return {
    rerender: (src: string) => act(() => view.update(<Probe src={src} />)),
  };
};

test('concurrent consumers of one uncached uri share a single probe', async () => {
  mount('https://x/shared.png', jest.fn());
  mount('https://x/shared.png', jest.fn());
  expect(getSize).toHaveBeenCalledTimes(1);
  mockCallbacks['https://x/shared.png'](600, 300);
  await flush();
});

test('a reused row never lays out with the previous uri dimensions', async () => {
  const styles: { width: number; height: number }[] = [];
  const row = mount('https://x/a.png', s => styles.push(s));
  mockCallbacks['https://x/a.png'](600, 300);
  await flush();
  expect(styles[styles.length - 1]).toEqual({ width: 300, height: 150 });

  row.rerender('https://x/b.png');
  // b has not resolved: fallback layout, not a's 300x150.
  expect(styles[styles.length - 1]).toEqual({ width: 300, height: 225 });
  mockCallbacks['https://x/b.png'](100, 400);
  await flush();
  expect(styles[styles.length - 1]).toEqual({ width: 90, height: 360 });
});

test('the dimension cache is bounded', async () => {
  const first = loadImageDimensions('https://x/0.png');
  mockCallbacks['https://x/0.png'](10, 10);
  await first;
  for (let i = 1; i <= 250; i++) {
    const p = loadImageDimensions(`https://x/${i}.png`);
    mockCallbacks[`https://x/${i}.png`](10, 10);
    await p;
  }
  getSize.mockClear();
  loadImageDimensions('https://x/0.png');
  expect(getSize).toHaveBeenCalledTimes(1);
});

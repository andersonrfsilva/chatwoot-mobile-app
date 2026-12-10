import reducer, { setCompactChat } from '../settingsSlice';
import { selectCompactChat } from '../settingsSelectors';
import type { RootState } from '@/store';

const wrap = (settings: unknown) => ({ settings }) as unknown as RootState;

describe('compactChat setting', () => {
  it('defaults to false', () => {
    expect(reducer(undefined, { type: 'init' }).compactChat).toBe(false);
  });

  it('is set by setCompactChat and read by the selector', () => {
    const state = reducer(undefined, setCompactChat(true));
    expect(state.compactChat).toBe(true);
    expect(selectCompactChat(wrap(state))).toBe(true);
  });

  it('selector returns false for old persisted state without the key', () => {
    const { compactChat: _omit, ...old } = reducer(undefined, { type: 'init' });
    expect(selectCompactChat(wrap(old))).toBe(false);
  });
});

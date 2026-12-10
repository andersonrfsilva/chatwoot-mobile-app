import reducer, { clearSearchResults, prepareNewSearch, setQuery } from '../searchSlice';
import { searchSection } from '../searchActions';
import type { SearchItem } from '../searchTypes';

const arg = (q: string, page = 1) => ({
  sectionId: 'conversations' as const,
  apiEndpoint: 'x',
  transformResponse: () => [],
  q,
  page,
});
const item = (id: number) => ({ id }) as unknown as SearchItem;

const begin = (state: ReturnType<typeof reducer>, q: string, requestId: string, page = 1) =>
  reducer(state, searchSection.pending(requestId, arg(q, page)));

describe('search slice request identity', () => {
  it('ignores a late result from an earlier request that used the same query text', () => {
    let state = reducer(undefined, setQuery('foo'));
    state = reducer(state, prepareNewSearch());
    state = begin(state, 'foo', 'A');
    // user cleared and retyped the same text before the first request settled
    state = reducer(state, clearSearchResults());
    state = reducer(state, setQuery('foo'));
    state = reducer(state, prepareNewSearch());
    state = begin(state, 'foo', 'B');

    state = reducer(state, searchSection.fulfilled({ items: [item(1)] }, 'A', arg('foo')));
    expect(state.sections.conversations.items).toEqual([]);
    expect(state.sections.conversations.isLoading).toBe(true);

    state = reducer(state, searchSection.fulfilled({ items: [item(2)] }, 'B', arg('foo')));
    expect(state.sections.conversations.items).toEqual([item(2)]);
    expect(state.sections.conversations.isLoading).toBe(false);
  });

  it('ignores the abort of an earlier request with the same query text', () => {
    let state = reducer(undefined, setQuery('foo'));
    state = reducer(state, prepareNewSearch());
    state = begin(state, 'foo', 'A');
    state = begin(state, 'foo', 'B');

    const aborted = searchSection.rejected(
      { name: 'AbortError', message: 'aborted' },
      'A',
      arg('foo'),
      undefined,
      undefined,
    );
    state = reducer(state, { ...aborted, meta: { ...aborted.meta, aborted: true } });
    expect(state.sections.conversations.isLoading).toBe(true);
    expect(state.sections.conversations.isCancelled).toBe(false);
  });

  it('does not append the same page twice when it was requested twice', () => {
    let state = reducer(undefined, setQuery('foo'));
    state = reducer(state, prepareNewSearch());
    state = begin(state, 'foo', 'A');
    state = reducer(
      state,
      searchSection.fulfilled(
        { items: Array.from({ length: 15 }, (_, i) => item(i)) },
        'A',
        arg('foo'),
      ),
    );
    state = begin(state, 'foo', 'P1', 2);
    state = begin(state, 'foo', 'P2', 2);
    const page = { items: [item(100)] };
    state = reducer(state, searchSection.fulfilled(page, 'P1', arg('foo', 2)));
    state = reducer(state, searchSection.fulfilled(page, 'P2', arg('foo', 2)));
    expect(state.sections.conversations.items.filter(i => i.id === (100 as never))).toHaveLength(1);
  });
});

import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { useSearchScreen } from '../useSearchScreen';

const mockListeners: Record<string, () => void> = {};
const mockNavigation = {
  addListener: (event: string, listener: () => void) => {
    mockListeners[event] = listener;
    return () => delete mockListeners[event];
  },
  canGoBack: () => false,
  goBack: jest.fn(),
};
const mockDispatch = jest.fn();
const mockSearchSection = jest.fn((arg: unknown) => ({ type: 'searchSection', arg }));
let mockSectionData: Record<string, unknown> = {};

jest.mock('@react-navigation/native', () => ({ useNavigation: () => mockNavigation }));
jest.mock('@/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: () => unknown) => selector(),
}));
jest.mock('@/store/search/searchSelectors', () => ({
  selectAllSearchSections: () => mockSectionData,
  selectSearchIsLoading: () => false,
  selectSearchIsCompleted: () => false,
  selectSearchQuery: () => 'foo',
}));
jest.mock('@/store/auth/authSelectors', () => ({ selectCurrentUserAccountId: () => 1 }));
jest.mock('@/store/search/searchActions', () => ({
  searchSection: (arg: unknown) => mockSearchSection(arg),
}));
jest.mock('@/store/search/searchSlice', () => ({
  clearSearchResults: () => ({ type: 'clear' }),
  prepareNewSearch: () => ({ type: 'prepare' }),
  setQuery: (q: string) => ({ type: 'setQuery', q }),
}));
jest.mock('@/store/search/searchTypes', () => ({ SEARCH_SECTION_IDS: ['conversations'] }));
jest.mock('@/screens/search/config', () => ({
  SEARCH_SECTIONS: [{ id: 'conversations', apiEndpoint: 'c', transformResponse: () => [] }],
}));
jest.mock('../../utils/recentSearches', () => ({
  RecentSearches: {
    get: jest.fn(() => new Promise(() => {})),
    add: jest.fn(() => new Promise(() => {})),
    clear: jest.fn(),
  },
}));

let mockApi!: ReturnType<typeof useSearchScreen>;
const Harness = () => {
  mockApi = useSearchScreen();
  return null;
};

describe('useSearchScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockDispatch.mockImplementation(action =>
      action.type === 'searchSection'
        ? Object.assign(new Promise(() => {}), { abort: jest.fn() })
        : action,
    );
    mockSectionData = {};
    act(() => {
      TestRenderer.create(<Harness />);
    });
  });
  afterEach(() => jest.useRealTimers());

  it('resumes a search whose debounce was cancelled by a blur before it ran', async () => {
    act(() => mockApi.handleSearchChange('foo'));
    act(() => mockListeners.blur());
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(mockSearchSection).not.toHaveBeenCalled();

    act(() => mockListeners.focus());
    expect(mockSearchSection).toHaveBeenCalledTimes(1);
    expect(mockSearchSection).toHaveBeenCalledWith(expect.objectContaining({ q: 'foo', page: 1 }));
  });

  it('does not rerun a search that already ran when the screen regains focus', () => {
    act(() => mockApi.handleSearchChange('foo'));
    act(() => {
      jest.advanceTimersByTime(600);
    });
    expect(mockSearchSection).toHaveBeenCalledTimes(1);
    act(() => mockListeners.blur());
    act(() => mockListeners.focus());
    expect(mockSearchSection).toHaveBeenCalledTimes(1);
  });

  it('requests a section page once for back-to-back end-reached callbacks', () => {
    mockSectionData = {
      conversations: { items: [], isLoading: false, currentPage: 2, hasMore: true },
    };
    act(() => {
      TestRenderer.create(<Harness />);
    });
    act(() => {
      mockApi.handleLoadMore('conversations');
      mockApi.handleLoadMore('conversations');
    });
    expect(mockSearchSection).toHaveBeenCalledTimes(1);
    expect(mockSearchSection).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }));
  });
});

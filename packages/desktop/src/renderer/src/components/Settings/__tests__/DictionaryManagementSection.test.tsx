/**
 * Tests for DictionaryManagementSection component
 */

import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DictionaryManagementSection } from '../DictionaryManagementSection';

const mockListDictionaryWords = jest.fn();
const mockRemoveWordFromDictionary = jest.fn();
const mockOnDictionaryChanged = jest.fn();

beforeAll(() => {
  (window as any).electronAPI = {
    spellcheckSettings: {
      listDictionaryWords: mockListDictionaryWords,
      removeWordFromDictionary: mockRemoveWordFromDictionary,
      onDictionaryChanged: mockOnDictionaryChanged,
      onChanged: jest.fn(() => () => {}),
      isWordMisspelled: jest.fn().mockReturnValue(false),
      getWordSuggestions: jest.fn().mockReturnValue([]),
      addWordToDictionary: jest.fn().mockResolvedValue(undefined),
      ignoreWord: jest.fn().mockResolvedValue(undefined),
    },
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockRemoveWordFromDictionary.mockResolvedValue(undefined);
  mockOnDictionaryChanged.mockReturnValue(() => {
    /* unsubscribe */
  });
});

describe('DictionaryManagementSection', () => {
  it('should render the section heading', async () => {
    mockListDictionaryWords.mockResolvedValue([]);
    render(<DictionaryManagementSection />);

    await waitFor(() => {
      expect(screen.getByText('Custom Dictionary')).toBeInTheDocument();
    });
  });

  it('should show empty state message when dictionary has no words', async () => {
    mockListDictionaryWords.mockResolvedValue([]);
    render(<DictionaryManagementSection />);

    await waitFor(() => {
      expect(screen.getByText(/no words/i)).toBeInTheDocument();
    });
  });

  it('should render each dictionary word', async () => {
    mockListDictionaryWords.mockResolvedValue(['foo', 'bar', 'baz']);
    render(<DictionaryManagementSection />);

    await waitFor(() => {
      expect(screen.getByText('foo')).toBeInTheDocument();
      expect(screen.getByText('bar')).toBeInTheDocument();
      expect(screen.getByText('baz')).toBeInTheDocument();
    });
  });

  it('should render a Remove button for each word', async () => {
    mockListDictionaryWords.mockResolvedValue(['foo', 'bar']);
    render(<DictionaryManagementSection />);

    await waitFor(() => {
      const removeButtons = screen.getAllByRole('button', { name: /remove/i });
      expect(removeButtons).toHaveLength(2);
    });
  });

  it('should call removeWordFromDictionary when Remove is clicked', async () => {
    mockListDictionaryWords.mockResolvedValue(['myword']);
    render(<DictionaryManagementSection />);

    await waitFor(() => {
      expect(screen.getByText('myword')).toBeInTheDocument();
    });

    const removeButton = screen.getByRole('button', { name: /remove/i });
    fireEvent.click(removeButton);

    await waitFor(() => {
      expect(mockRemoveWordFromDictionary).toHaveBeenCalledWith('myword');
    });
  });

  it('should reload the word list after removing a word', async () => {
    mockListDictionaryWords.mockResolvedValueOnce(['foo', 'bar']).mockResolvedValueOnce(['bar']);

    render(<DictionaryManagementSection />);

    await waitFor(() => {
      expect(screen.getByText('foo')).toBeInTheDocument();
    });

    const removeButtons = screen.getAllByRole('button', { name: /remove/i });
    fireEvent.click(removeButtons[0]!);

    await waitFor(() => {
      expect(mockListDictionaryWords).toHaveBeenCalledTimes(2);
      expect(screen.queryByText('foo')).not.toBeInTheDocument();
      expect(screen.getByText('bar')).toBeInTheDocument();
    });
  });

  it('should subscribe to onDictionaryChanged on mount', async () => {
    mockListDictionaryWords.mockResolvedValue([]);
    render(<DictionaryManagementSection />);

    await waitFor(() => {
      expect(mockOnDictionaryChanged).toHaveBeenCalled();
    });
  });

  it('should unsubscribe from onDictionaryChanged on unmount', async () => {
    mockListDictionaryWords.mockResolvedValue([]);
    const unsubscribe = jest.fn();
    mockOnDictionaryChanged.mockReturnValue(unsubscribe);

    const { unmount } = render(<DictionaryManagementSection />);
    await waitFor(() => expect(mockOnDictionaryChanged).toHaveBeenCalled());

    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('should reload the word list when dictionary change broadcast is received', async () => {
    let broadcastCallback: () => void = () => {};
    mockOnDictionaryChanged.mockImplementation((cb: () => void) => {
      broadcastCallback = cb;
      return () => {};
    });
    mockListDictionaryWords.mockResolvedValueOnce([]).mockResolvedValueOnce(['newword']);

    render(<DictionaryManagementSection />);

    await waitFor(() => {
      expect(screen.getByText(/no words/i)).toBeInTheDocument();
    });

    act(() => {
      broadcastCallback();
    });

    await waitFor(() => {
      expect(screen.getByText('newword')).toBeInTheDocument();
    });
  });
});

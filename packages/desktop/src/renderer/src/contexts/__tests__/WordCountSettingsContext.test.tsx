/**
 * Tests for WordCountSettingsContext
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { WordCountSettingsProvider, useWordCountSettings } from '../WordCountSettingsContext';

// Mock window.electronAPI
const mockElectronAPI = {
  appState: {
    get: jest.fn(),
    set: jest.fn().mockResolvedValue(undefined),
  },
};

beforeAll(() => {
  (window as any).electronAPI = mockElectronAPI;
});

beforeEach(() => {
  jest.clearAllMocks();
  mockElectronAPI.appState.get.mockImplementation((key: string) => {
    if (key === 'wordCountEnabled') return Promise.resolve('true');
    if (key === 'wordCountIncludeSubfolders') return Promise.resolve('false');
    return Promise.resolve(null);
  });
});

function TestConsumer() {
  const { showWordCount, includeSubfolders, isLoading } = useWordCountSettings();
  return (
    <div>
      <span data-testid="showWordCount">{String(showWordCount)}</span>
      <span data-testid="includeSubfolders">{String(includeSubfolders)}</span>
      <span data-testid="isLoading">{String(isLoading)}</span>
    </div>
  );
}

describe('WordCountSettingsContext', () => {
  describe('Provider', () => {
    it('should load settings on mount', async () => {
      render(
        <WordCountSettingsProvider>
          <TestConsumer />
        </WordCountSettingsProvider>
      );

      expect(screen.getByTestId('isLoading')).toHaveTextContent('true');

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('showWordCount')).toHaveTextContent('true');
      expect(screen.getByTestId('includeSubfolders')).toHaveTextContent('false');
    });

    it('should load disabled word count correctly', async () => {
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'wordCountEnabled') return Promise.resolve('false');
        if (key === 'wordCountIncludeSubfolders') return Promise.resolve('false');
        return Promise.resolve(null);
      });

      render(
        <WordCountSettingsProvider>
          <TestConsumer />
        </WordCountSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('showWordCount')).toHaveTextContent('false');
    });

    it('should load includeSubfolders enabled correctly', async () => {
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'wordCountEnabled') return Promise.resolve('true');
        if (key === 'wordCountIncludeSubfolders') return Promise.resolve('true');
        return Promise.resolve(null);
      });

      render(
        <WordCountSettingsProvider>
          <TestConsumer />
        </WordCountSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('includeSubfolders')).toHaveTextContent('true');
    });

    it('should default showWordCount to false when not set', async () => {
      mockElectronAPI.appState.get.mockResolvedValue(null);

      render(
        <WordCountSettingsProvider>
          <TestConsumer />
        </WordCountSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('showWordCount')).toHaveTextContent('false');
      expect(screen.getByTestId('includeSubfolders')).toHaveTextContent('false');
    });
  });

  describe('setters', () => {
    it('should save showWordCount setting', async () => {
      function SetterTest() {
        const { setShowWordCount } = useWordCountSettings();
        return <button onClick={() => void setShowWordCount(true)}>Toggle</button>;
      }

      render(
        <WordCountSettingsProvider>
          <SetterTest />
        </WordCountSettingsProvider>
      );

      await waitFor(() => {
        expect(mockElectronAPI.appState.get).toHaveBeenCalled();
      });

      screen.getByText('Toggle').click();

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('wordCountEnabled', 'true');
      });
    });

    it('should save includeSubfolders setting', async () => {
      function SetterTest() {
        const { setIncludeSubfolders } = useWordCountSettings();
        return <button onClick={() => void setIncludeSubfolders(true)}>Toggle</button>;
      }

      render(
        <WordCountSettingsProvider>
          <SetterTest />
        </WordCountSettingsProvider>
      );

      await waitFor(() => {
        expect(mockElectronAPI.appState.get).toHaveBeenCalled();
      });

      screen.getByText('Toggle').click();

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith(
          'wordCountIncludeSubfolders',
          'true'
        );
      });
    });

    it('should update local state immediately on setShowWordCount', async () => {
      function SetterTest() {
        const { showWordCount, setShowWordCount } = useWordCountSettings();
        return (
          <div>
            <span data-testid="showWordCount">{String(showWordCount)}</span>
            <button onClick={() => void setShowWordCount(true)}>Enable</button>
          </div>
        );
      }

      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'wordCountEnabled') return Promise.resolve('false');
        return Promise.resolve(null);
      });

      render(
        <WordCountSettingsProvider>
          <SetterTest />
        </WordCountSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('showWordCount')).toHaveTextContent('false');
      });

      screen.getByText('Enable').click();

      await waitFor(() => {
        expect(screen.getByTestId('showWordCount')).toHaveTextContent('true');
      });
    });
  });
});

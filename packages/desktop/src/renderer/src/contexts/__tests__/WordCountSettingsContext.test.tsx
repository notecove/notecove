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
    if (key === 'wordCountShowReadingTime') return Promise.resolve('false');
    if (key === 'wordCountWpm') return Promise.resolve('200');
    if (key === 'wordCountNumberFormat') return Promise.resolve('system');
    return Promise.resolve(null);
  });
});

function TestConsumer() {
  const { showWordCount, includeSubfolders, showReadingTime, wpm, numberFormat, isLoading } =
    useWordCountSettings();
  return (
    <div>
      <span data-testid="showWordCount">{String(showWordCount)}</span>
      <span data-testid="includeSubfolders">{String(includeSubfolders)}</span>
      <span data-testid="showReadingTime">{String(showReadingTime)}</span>
      <span data-testid="wpm">{String(wpm)}</span>
      <span data-testid="numberFormat">{numberFormat}</span>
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

  describe('new fields: showReadingTime, wpm, numberFormat', () => {
    it('should load showReadingTime from storage', async () => {
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'wordCountShowReadingTime') return Promise.resolve('true');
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

      expect(screen.getByTestId('showReadingTime')).toHaveTextContent('true');
    });

    it('should default showReadingTime to false when not set', async () => {
      mockElectronAPI.appState.get.mockResolvedValue(null);

      render(
        <WordCountSettingsProvider>
          <TestConsumer />
        </WordCountSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('showReadingTime')).toHaveTextContent('false');
    });

    it('should load wpm from storage', async () => {
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'wordCountWpm') return Promise.resolve('250');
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

      expect(screen.getByTestId('wpm')).toHaveTextContent('250');
    });

    it('should default wpm to 200 when not set', async () => {
      mockElectronAPI.appState.get.mockResolvedValue(null);

      render(
        <WordCountSettingsProvider>
          <TestConsumer />
        </WordCountSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('wpm')).toHaveTextContent('200');
    });

    it('should load numberFormat from storage', async () => {
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'wordCountNumberFormat') return Promise.resolve('commas');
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

      expect(screen.getByTestId('numberFormat')).toHaveTextContent('commas');
    });

    it('should default numberFormat to system when not set', async () => {
      mockElectronAPI.appState.get.mockResolvedValue(null);

      render(
        <WordCountSettingsProvider>
          <TestConsumer />
        </WordCountSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('numberFormat')).toHaveTextContent('system');
    });

    it('should save showReadingTime setting', async () => {
      function SetterTest() {
        const { setShowReadingTime } = useWordCountSettings();
        return <button onClick={() => void setShowReadingTime(true)}>Toggle</button>;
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
          'wordCountShowReadingTime',
          'true'
        );
      });
    });

    it('should save wpm setting', async () => {
      function SetterTest() {
        const { setWpm } = useWordCountSettings();
        return <button onClick={() => void setWpm(250)}>Set</button>;
      }

      render(
        <WordCountSettingsProvider>
          <SetterTest />
        </WordCountSettingsProvider>
      );

      await waitFor(() => {
        expect(mockElectronAPI.appState.get).toHaveBeenCalled();
      });

      screen.getByText('Set').click();

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('wordCountWpm', '250');
      });
    });

    it('should save numberFormat setting', async () => {
      function SetterTest() {
        const { setNumberFormat } = useWordCountSettings();
        return <button onClick={() => void setNumberFormat('periods')}>Set</button>;
      }

      render(
        <WordCountSettingsProvider>
          <SetterTest />
        </WordCountSettingsProvider>
      );

      await waitFor(() => {
        expect(mockElectronAPI.appState.get).toHaveBeenCalled();
      });

      screen.getByText('Set').click();

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith(
          'wordCountNumberFormat',
          'periods'
        );
      });
    });
  });
});

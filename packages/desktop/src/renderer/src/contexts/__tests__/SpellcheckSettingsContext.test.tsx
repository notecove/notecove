/**
 * Tests for SpellcheckSettingsContext
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
  SpellcheckSettingsProvider,
  useSpellcheckSettings,
  getSpellcheckEnabled,
  SpellcheckSettingsSync,
} from '../SpellcheckSettingsContext';

// Mock window.electronAPI
const mockElectronAPI = {
  appState: {
    get: jest.fn(),
    set: jest.fn().mockResolvedValue(undefined),
  },
  spellcheckSettings: {
    onChanged: jest.fn((_callback: () => void) => () => {
      /* unsubscribe */
    }),
    onDictionaryChanged: jest.fn((_callback: () => void) => () => {}),
    isWordMisspelled: jest.fn().mockReturnValue(false),
    getWordSuggestions: jest.fn().mockReturnValue([]),
    addWordToDictionary: jest.fn().mockResolvedValue(undefined),
    removeWordFromDictionary: jest.fn().mockResolvedValue(undefined),
    listDictionaryWords: jest.fn().mockResolvedValue([]),
    ignoreWord: jest.fn().mockResolvedValue(undefined),
  },
};

// Set up global mocks before tests
beforeAll(() => {
  (window as any).electronAPI = mockElectronAPI;
});

beforeEach(() => {
  jest.clearAllMocks();
  // Default to enabled
  mockElectronAPI.appState.get.mockImplementation((key: string) => {
    if (key === 'spellcheckEnabled') return Promise.resolve('true');
    return Promise.resolve(null);
  });
});

// Test component to display context values
function TestConsumer() {
  const { spellcheckEnabled, isLoading } = useSpellcheckSettings();
  return (
    <div>
      <span data-testid="spellcheckEnabled">{String(spellcheckEnabled)}</span>
      <span data-testid="isLoading">{String(isLoading)}</span>
    </div>
  );
}

describe('SpellcheckSettingsContext', () => {
  describe('Provider', () => {
    it('should load settings on mount', async () => {
      render(
        <SpellcheckSettingsProvider>
          <TestConsumer />
        </SpellcheckSettingsProvider>
      );

      expect(screen.getByTestId('isLoading')).toHaveTextContent('true');

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('spellcheckEnabled')).toHaveTextContent('true');
    });

    it('should load disabled setting correctly', async () => {
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'spellcheckEnabled') return Promise.resolve('false');
        return Promise.resolve(null);
      });

      render(
        <SpellcheckSettingsProvider>
          <TestConsumer />
        </SpellcheckSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('spellcheckEnabled')).toHaveTextContent('false');
    });

    it('should default to true when setting is not set', async () => {
      mockElectronAPI.appState.get.mockResolvedValue(null);

      render(
        <SpellcheckSettingsProvider>
          <TestConsumer />
        </SpellcheckSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('spellcheckEnabled')).toHaveTextContent('true');
    });
  });

  describe('setters', () => {
    it('should save spellcheckEnabled setting', async () => {
      function SetterTest() {
        const { setSpellcheckEnabled } = useSpellcheckSettings();
        return <button onClick={() => void setSpellcheckEnabled(false)}>Toggle</button>;
      }

      render(
        <SpellcheckSettingsProvider>
          <SetterTest />
        </SpellcheckSettingsProvider>
      );

      await waitFor(() => {
        expect(mockElectronAPI.appState.get).toHaveBeenCalled();
      });

      screen.getByText('Toggle').click();

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('spellcheckEnabled', 'false');
      });
    });
  });

  describe('sync getters for non-React code', () => {
    it('should sync module-level getter when context updates', async () => {
      render(
        <SpellcheckSettingsProvider>
          <SpellcheckSettingsSync />
          <TestConsumer />
        </SpellcheckSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(getSpellcheckEnabled()).toBe(true);
    });

    it('should reflect disabled setting in module-level getter', async () => {
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'spellcheckEnabled') return Promise.resolve('false');
        return Promise.resolve(null);
      });

      render(
        <SpellcheckSettingsProvider>
          <SpellcheckSettingsSync />
          <TestConsumer />
        </SpellcheckSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(getSpellcheckEnabled()).toBe(false);
    });
  });

  describe('broadcast listener', () => {
    it('should subscribe to spellcheck settings broadcasts on mount', async () => {
      render(
        <SpellcheckSettingsProvider>
          <TestConsumer />
        </SpellcheckSettingsProvider>
      );

      await waitFor(() => {
        expect(mockElectronAPI.spellcheckSettings.onChanged).toHaveBeenCalled();
      });
    });

    it('should reload settings when broadcast is received', async () => {
      let broadcastCallback: () => void = () => {
        /* no-op */
      };
      mockElectronAPI.spellcheckSettings.onChanged.mockImplementation((callback: () => void) => {
        broadcastCallback = callback;
        return () => {
          /* unsubscribe */
        };
      });

      render(
        <SpellcheckSettingsProvider>
          <SpellcheckSettingsSync />
          <TestConsumer />
        </SpellcheckSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('spellcheckEnabled')).toHaveTextContent('true');

      // Change mock to return disabled
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'spellcheckEnabled') return Promise.resolve('false');
        return Promise.resolve(null);
      });

      // Trigger broadcast
      broadcastCallback();

      await waitFor(() => {
        expect(screen.getByTestId('spellcheckEnabled')).toHaveTextContent('false');
      });
    });
  });
});

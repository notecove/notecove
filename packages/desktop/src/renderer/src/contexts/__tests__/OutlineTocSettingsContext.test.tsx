/**
 * Tests for OutlineTocSettingsContext
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { OutlineTocSettingsProvider, useOutlineTocSettings } from '../OutlineTocSettingsContext';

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
  mockElectronAPI.appState.get.mockResolvedValue(null);
});

function TestConsumer() {
  const { showOutlineToc, outlineTocVisible, isLoading } = useOutlineTocSettings();
  return (
    <div>
      <span data-testid="showOutlineToc">{String(showOutlineToc)}</span>
      <span data-testid="outlineTocVisible">{String(outlineTocVisible)}</span>
      <span data-testid="isLoading">{String(isLoading)}</span>
    </div>
  );
}

describe('OutlineTocSettingsContext', () => {
  describe('Provider', () => {
    it('should default to true when setting is not stored', async () => {
      render(
        <OutlineTocSettingsProvider>
          <TestConsumer />
        </OutlineTocSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('showOutlineToc')).toHaveTextContent('true');
      expect(screen.getByTestId('outlineTocVisible')).toHaveTextContent('true');
    });

    it('should load false when stored as "false"', async () => {
      mockElectronAPI.appState.get.mockResolvedValue('false');

      render(
        <OutlineTocSettingsProvider>
          <TestConsumer />
        </OutlineTocSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('showOutlineToc')).toHaveTextContent('false');
      expect(screen.getByTestId('outlineTocVisible')).toHaveTextContent('false');
    });

    it('should load true when stored as "true"', async () => {
      mockElectronAPI.appState.get.mockResolvedValue('true');

      render(
        <OutlineTocSettingsProvider>
          <TestConsumer />
        </OutlineTocSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('isLoading')).toHaveTextContent('false');
      });

      expect(screen.getByTestId('showOutlineToc')).toHaveTextContent('true');
      expect(screen.getByTestId('outlineTocVisible')).toHaveTextContent('true');
    });
  });

  describe('setShowOutlineToc', () => {
    it('should persist false to appState when disabled', async () => {
      function SetterTest() {
        const { setShowOutlineToc } = useOutlineTocSettings();
        return <button onClick={() => void setShowOutlineToc(false)}>Disable</button>;
      }

      render(
        <OutlineTocSettingsProvider>
          <SetterTest />
        </OutlineTocSettingsProvider>
      );

      await waitFor(() => {
        expect(mockElectronAPI.appState.get).toHaveBeenCalled();
      });

      screen.getByText('Disable').click();

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('showOutlineToc', 'false');
      });
    });

    it('should persist true to appState when enabled', async () => {
      mockElectronAPI.appState.get.mockResolvedValue('false');

      function SetterTest() {
        const { setShowOutlineToc } = useOutlineTocSettings();
        return <button onClick={() => void setShowOutlineToc(true)}>Enable</button>;
      }

      render(
        <OutlineTocSettingsProvider>
          <SetterTest />
        </OutlineTocSettingsProvider>
      );

      await waitFor(() => {
        expect(mockElectronAPI.appState.get).toHaveBeenCalled();
      });

      screen.getByText('Enable').click();

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('showOutlineToc', 'true');
      });
    });

    it('should also update outlineTocVisible when default changes (Option B)', async () => {
      mockElectronAPI.appState.get.mockResolvedValue('true');

      function SetterTest() {
        const { setShowOutlineToc, outlineTocVisible } = useOutlineTocSettings();
        return (
          <>
            <span data-testid="outlineTocVisible">{String(outlineTocVisible)}</span>
            <button onClick={() => void setShowOutlineToc(false)}>Disable</button>
          </>
        );
      }

      render(
        <OutlineTocSettingsProvider>
          <SetterTest />
        </OutlineTocSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('outlineTocVisible')).toHaveTextContent('true');
      });

      screen.getByText('Disable').click();

      await waitFor(() => {
        expect(screen.getByTestId('outlineTocVisible')).toHaveTextContent('false');
      });
    });
  });

  describe('setOutlineTocVisible', () => {
    it('should toggle session state without touching appState', async () => {
      function ToggleTest() {
        const { outlineTocVisible, setOutlineTocVisible } = useOutlineTocSettings();
        return (
          <>
            <span data-testid="outlineTocVisible">{String(outlineTocVisible)}</span>
            <button onClick={() => setOutlineTocVisible(false)}>Hide</button>
          </>
        );
      }

      render(
        <OutlineTocSettingsProvider>
          <ToggleTest />
        </OutlineTocSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('outlineTocVisible')).toHaveTextContent('true');
      });

      screen.getByText('Hide').click();

      await waitFor(() => {
        expect(screen.getByTestId('outlineTocVisible')).toHaveTextContent('false');
      });
      // Session toggle must NOT persist to appState
      expect(mockElectronAPI.appState.set).not.toHaveBeenCalled();
    });

    it('should toggle back to visible', async () => {
      mockElectronAPI.appState.get.mockResolvedValue('false');

      function ToggleTest() {
        const { outlineTocVisible, setOutlineTocVisible } = useOutlineTocSettings();
        return (
          <>
            <span data-testid="outlineTocVisible">{String(outlineTocVisible)}</span>
            <button onClick={() => setOutlineTocVisible(true)}>Show</button>
          </>
        );
      }

      render(
        <OutlineTocSettingsProvider>
          <ToggleTest />
        </OutlineTocSettingsProvider>
      );

      await waitFor(() => {
        expect(screen.getByTestId('outlineTocVisible')).toHaveTextContent('false');
      });

      screen.getByText('Show').click();

      await waitFor(() => {
        expect(screen.getByTestId('outlineTocVisible')).toHaveTextContent('true');
      });
      expect(mockElectronAPI.appState.set).not.toHaveBeenCalled();
    });
  });
});

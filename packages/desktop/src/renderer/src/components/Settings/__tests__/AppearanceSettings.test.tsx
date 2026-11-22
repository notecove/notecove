/**
 * AppearanceSettings Tests
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { AppearanceSettings } from '../AppearanceSettings';
import { CheckboxSettingsProvider } from '../../../contexts/CheckboxSettingsContext';
import { WordCountSettingsProvider } from '../../../contexts/WordCountSettingsContext';
import { SpellcheckSettingsProvider } from '../../../contexts/SpellcheckSettingsContext';
import { OutlineTocSettingsProvider } from '../../../contexts/OutlineTocSettingsContext';
import { PomodoroSettingsProvider } from '../../../contexts/PomodoroSettingsContext';
import type { ThemePresetId } from '../../../themePresets';

// Mock window.electronAPI
const mockElectronAPI = {
  theme: {
    set: jest.fn().mockResolvedValue(undefined),
  },
  appState: {
    get: jest.fn(),
    set: jest.fn().mockResolvedValue(undefined),
  },
  checkboxSettings: {
    onChanged: jest.fn(() => () => {
      /* unsubscribe */
    }),
  },
  spellcheckSettings: {
    onChanged: jest.fn(() => () => {
      /* unsubscribe */
    }),
    onDictionaryChanged: jest.fn(() => () => {}),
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
  // Default: all settings enabled/as-expected
  mockElectronAPI.appState.get.mockImplementation((key: string) => {
    if (key === 'checkboxStrikethrough') return Promise.resolve('true');
    if (key === 'checkboxAutoReorder') return Promise.resolve('true');
    if (key === 'checkboxNopeEnabled') return Promise.resolve('true');
    if (key === 'wordCountEnabled') return Promise.resolve('false');
    if (key === 'wordCountIncludeSubfolders') return Promise.resolve('false');
    if (key === 'wordCountShowReadingTime') return Promise.resolve('false');
    if (key === 'wordCountWpm') return Promise.resolve('200');
    if (key === 'wordCountNumberFormat') return Promise.resolve('system');
    if (key === 'spellcheckEnabled') return Promise.resolve('true');
    if (key === 'showOutlineToc') return Promise.resolve('true');
    if (key === 'pomodoroEnabled') return Promise.resolve('true');
    if (key === 'pomodoroWorkDuration') return Promise.resolve('25');
    if (key === 'pomodoroShortBreakDuration') return Promise.resolve('5');
    if (key === 'pomodoroLongBreakDuration') return Promise.resolve('15');
    return Promise.resolve(null);
  });
});

// Wrapper with required providers
function renderWithProvider(themePreset: ThemePresetId = 'light') {
  return render(
    <SpellcheckSettingsProvider>
      <CheckboxSettingsProvider>
        <WordCountSettingsProvider>
          <PomodoroSettingsProvider>
            <OutlineTocSettingsProvider>
              <AppearanceSettings themePreset={themePreset} />
            </OutlineTocSettingsProvider>
          </PomodoroSettingsProvider>
        </WordCountSettingsProvider>
      </CheckboxSettingsProvider>
    </SpellcheckSettingsProvider>
  );
}

describe('AppearanceSettings', () => {
  describe('Theme preset picker', () => {
    it('should render all 4 theme preset options', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByText('Light')).toBeInTheDocument();
        expect(screen.getByText('VS Code Dark')).toBeInTheDocument();
        expect(screen.getByText('GitHub Dark')).toBeInTheDocument();
        expect(screen.getByText('Warm Dark')).toBeInTheDocument();
      });
    });

    it('should mark the active preset as selected', async () => {
      renderWithProvider('github-dark');

      await waitFor(() => {
        const selectedButton = screen.getByRole('button', { name: /GitHub Dark/i });
        expect(selectedButton).toHaveAttribute('aria-pressed', 'true');
      });
    });

    it('should call theme.set with preset ID when a preset is clicked', async () => {
      renderWithProvider('light');

      const vsDarkButton = screen.getByRole('button', { name: /VS Code Dark/i });
      fireEvent.click(vsDarkButton);

      await waitFor(() => {
        expect(mockElectronAPI.theme.set).toHaveBeenCalledWith('vs-code-dark');
      });
    });

    it('should not call theme.set when already-active preset is clicked', async () => {
      renderWithProvider('light');

      const lightButton = screen.getByRole('button', { name: /Light/i });
      fireEvent.click(lightButton);

      await waitFor(() => {
        expect(mockElectronAPI.theme.set).not.toHaveBeenCalled();
      });
    });

    it('WCAG D-10: should render High Contrast theme preset', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByText('High Contrast')).toBeInTheDocument();
      });
    });

    it('WCAG D-10: High Contrast preset button should be keyboard accessible (Enter)', async () => {
      renderWithProvider('light');

      await waitFor(() => {
        const hcButton = screen.getByRole('button', { name: /High Contrast/i });
        expect(hcButton).toBeInTheDocument();
        fireEvent.keyDown(hcButton, { key: 'Enter' });
      });

      await waitFor(() => {
        expect(mockElectronAPI.theme.set).toHaveBeenCalledWith('high-contrast');
      });
    });

    it('WCAG D-05: theme preset buttons should respond to Space keydown', async () => {
      renderWithProvider('light');

      await waitFor(() => {
        const vsDarkButton = screen.getByRole('button', { name: /VS Code Dark/i });
        fireEvent.keyDown(vsDarkButton, { key: ' ' });
      });

      await waitFor(() => {
        expect(mockElectronAPI.theme.set).toHaveBeenCalledWith('vs-code-dark');
      });
    });
  });

  describe('Checkbox settings toggles', () => {
    it('should render strikethrough toggle', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Strikethrough completed items')).toBeInTheDocument();
      });
    });

    it('should render auto-reorder toggle', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Move completed items to bottom')).toBeInTheDocument();
      });
    });

    it('should render nope state toggle', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Enable nope state for checkboxes')).toBeInTheDocument();
      });
    });

    it('should save strikethrough setting when toggled', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Strikethrough completed items')).toBeInTheDocument();
      });

      const toggle = screen.getByLabelText('Strikethrough completed items');
      fireEvent.click(toggle);

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('checkboxStrikethrough', 'false');
      });
    });

    it('should save auto-reorder setting when toggled', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Move completed items to bottom')).toBeInTheDocument();
      });

      const toggle = screen.getByLabelText('Move completed items to bottom');
      fireEvent.click(toggle);

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('checkboxAutoReorder', 'false');
      });
    });

    it('should save nope state setting when toggled', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Enable nope state for checkboxes')).toBeInTheDocument();
      });

      const toggle = screen.getByLabelText('Enable nope state for checkboxes');
      fireEvent.click(toggle);

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('checkboxNopeEnabled', 'false');
      });
    });

    it('should show toggles as checked when settings are enabled', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Strikethrough completed items')).toBeChecked();
        expect(screen.getByLabelText('Move completed items to bottom')).toBeChecked();
        expect(screen.getByLabelText('Enable nope state for checkboxes')).toBeChecked();
      });
    });

    it('should show toggles as unchecked when settings are disabled', async () => {
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'checkboxStrikethrough') return Promise.resolve('false');
        if (key === 'checkboxAutoReorder') return Promise.resolve('false');
        if (key === 'checkboxNopeEnabled') return Promise.resolve('false');
        if (key === 'wordCountEnabled') return Promise.resolve('false');
        if (key === 'wordCountIncludeSubfolders') return Promise.resolve('false');
        return Promise.resolve(null);
      });

      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Strikethrough completed items')).not.toBeChecked();
        expect(screen.getByLabelText('Move completed items to bottom')).not.toBeChecked();
        expect(screen.getByLabelText('Enable nope state for checkboxes')).not.toBeChecked();
      });
    });
  });

  describe('Unsaved comment warning toggle', () => {
    it('should render the toggle, checked by default', async () => {
      renderWithProvider();

      await waitFor(() => {
        const toggle = screen.getByLabelText('Warn about unsaved comments');
        expect(toggle).toBeInTheDocument();
        expect(toggle).toBeChecked();
      });
    });

    it('describes both the task-state-change and window/tab-close cases it covers (gh#89)', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Warn about unsaved comments')).toBeInTheDocument();
      });
      expect(screen.getByText(/closing a window or tab/i)).toBeInTheDocument();
      expect(screen.getByText(/changing a task's state/i)).toBeInTheDocument();
    });

    it('should render unchecked when the preference is explicitly off', async () => {
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'warnOnTaskStateChangeWithUnsavedComment') return Promise.resolve('false');
        return Promise.resolve(null);
      });

      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Warn about unsaved comments')).not.toBeChecked();
      });
    });

    it('should save the preference when toggled off', async () => {
      renderWithProvider();

      const toggle = await screen.findByLabelText('Warn about unsaved comments');
      fireEvent.click(toggle);

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith(
          'warnOnTaskStateChangeWithUnsavedComment',
          'false'
        );
      });
    });
  });

  describe('Spellcheck toggle', () => {
    it('should render spellcheck toggle', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Enable spellcheck')).toBeInTheDocument();
      });
    });

    it('should show spellcheck toggle as checked by default', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Enable spellcheck')).toBeChecked();
      });
    });

    it('should save spellcheck setting when toggled', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Enable spellcheck')).toBeInTheDocument();
      });

      const toggle = screen.getByLabelText('Enable spellcheck');
      fireEvent.click(toggle);

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('spellcheckEnabled', 'false');
      });
    });
  });

  describe('Word count toggles', () => {
    it('should render show word count toggle', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Show word count in status bar')).toBeInTheDocument();
      });
    });

    it('should render include subfolders toggle', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(
          screen.getByLabelText('Include sub-folders in folder word count')
        ).toBeInTheDocument();
      });
    });

    it('should show word count toggle as unchecked by default', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Show word count in status bar')).not.toBeChecked();
      });
    });

    it('should save word count enabled setting when toggled', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Show word count in status bar')).toBeInTheDocument();
      });

      const toggle = screen.getByLabelText('Show word count in status bar');
      fireEvent.click(toggle);

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('wordCountEnabled', 'true');
      });
    });

    it('should save include subfolders setting when toggled', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(
          screen.getByLabelText('Include sub-folders in folder word count')
        ).toBeInTheDocument();
      });

      const toggle = screen.getByLabelText('Include sub-folders in folder word count');
      fireEvent.click(toggle);

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith(
          'wordCountIncludeSubfolders',
          'true'
        );
      });
    });

    it('should render show reading time toggle', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Show reading time estimate')).toBeInTheDocument();
      });
    });

    it('should show reading time toggle as unchecked by default', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Show reading time estimate')).not.toBeChecked();
      });
    });

    it('should save reading time setting when toggled', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Show reading time estimate')).toBeInTheDocument();
      });

      const toggle = screen.getByLabelText('Show reading time estimate');
      fireEvent.click(toggle);

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith(
          'wordCountShowReadingTime',
          'true'
        );
      });
    });

    it('should render number format selector', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Number format')).toBeInTheDocument();
      });
    });

    it('should save number format setting when changed', async () => {
      mockElectronAPI.appState.get.mockImplementation((key: string) => {
        if (key === 'wordCountEnabled') return Promise.resolve('true');
        if (key === 'wordCountIncludeSubfolders') return Promise.resolve('false');
        if (key === 'wordCountShowReadingTime') return Promise.resolve('false');
        if (key === 'wordCountWpm') return Promise.resolve('200');
        if (key === 'wordCountNumberFormat') return Promise.resolve('system');
        if (key === 'checkboxStrikethrough') return Promise.resolve('true');
        if (key === 'checkboxAutoReorder') return Promise.resolve('true');
        if (key === 'checkboxNopeEnabled') return Promise.resolve('true');
        if (key === 'spellcheckEnabled') return Promise.resolve('true');
        return Promise.resolve(null);
      });

      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Number format')).toBeInTheDocument();
      });

      // Open the MUI Select dropdown
      const selectButton = screen.getByRole('combobox', { name: /number format/i });
      fireEvent.mouseDown(selectButton);

      // Click the "Commas" option
      await waitFor(() => {
        expect(screen.getByRole('option', { name: /commas/i })).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole('option', { name: /commas/i }));

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith(
          'wordCountNumberFormat',
          'commas'
        );
      });
    });
  });

  describe('Outline TOC toggle', () => {
    it('should render show outline panel toggle', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Show outline panel by default')).toBeInTheDocument();
      });
    });

    it('should show outline toggle as checked by default', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Show outline panel by default')).toBeChecked();
      });
    });

    it('should save outline TOC setting when toggled off', async () => {
      renderWithProvider();

      await waitFor(() => {
        expect(screen.getByLabelText('Show outline panel by default')).toBeInTheDocument();
      });

      const toggle = screen.getByLabelText('Show outline panel by default');
      fireEvent.click(toggle);

      await waitFor(() => {
        expect(mockElectronAPI.appState.set).toHaveBeenCalledWith('showOutlineToc', 'false');
      });
    });
  });
});

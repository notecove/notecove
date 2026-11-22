/**
 * Appearance Settings Component
 *
 * Visual/theme settings:
 * - Theme preset picker (Light, VS Code Dark, GitHub Dark, Warm Dark)
 * - Font family selection
 * - Checkbox behavior toggles
 * - Word count display toggles
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Box,
  Typography,
  FormControlLabel,
  Switch,
  Divider,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  type SelectChangeEvent,
} from '@mui/material';
import { AppStateKey, FONT_FAMILIES, type BodyFontFamily } from '@notecove/shared';
import { useCheckboxSettings } from '../../contexts/CheckboxSettingsContext';
import { useFontSettings } from '../../contexts/FontSettingsContext';
import { useDefaultPageWidth } from '../../contexts/PageWidthContext';
import { useWordCountSettings, type NumberFormat } from '../../contexts/WordCountSettingsContext';
import { useSpellcheckSettings } from '../../contexts/SpellcheckSettingsContext';
import { useOutlineTocSettings } from '../../contexts/OutlineTocSettingsContext';
import { usePomodoroSettings } from '../../contexts/PomodoroSettingsContext';
import { THEME_PRESETS, type ThemePresetId } from '../../themePresets';
import { DictionaryManagementSection } from './DictionaryManagementSection';
import { IS_MAC } from '../../utils/platform';

const isMac = IS_MAC;

interface AppearanceSettingsProps {
  themePreset: ThemePresetId;
}

export const AppearanceSettings: React.FC<AppearanceSettingsProps> = ({ themePreset }) => {
  const {
    strikethrough,
    autoReorder,
    nopeEnabled,
    setStrikethrough,
    setAutoReorder,
    setNopeEnabled,
    isLoading: checkboxLoading,
  } = useCheckboxSettings();

  const { fontFamily, setFontFamily, isLoading: fontLoading } = useFontSettings();
  const { defaultWidth, setDefaultWidth, isLoading: pageWidthLoading } = useDefaultPageWidth();

  const {
    showWordCount,
    showFolderWordCount,
    includeSubfolders,
    showReadingTime,
    wpm,
    numberFormat,
    setShowWordCount,
    setShowFolderWordCount,
    setIncludeSubfolders,
    setShowReadingTime,
    setWpm,
    setNumberFormat,
    isLoading: wordCountLoading,
  } = useWordCountSettings();

  const { pomodoroEnabled, setPomodoroEnabled, isLoading: pomodoroLoading } = usePomodoroSettings();

  const {
    spellcheckEnabled,
    setSpellcheckEnabled,
    isLoading: spellcheckLoading,
  } = useSpellcheckSettings();

  const {
    showOutlineToc,
    setShowOutlineToc,
    isLoading: outlineTocLoading,
  } = useOutlineTocSettings();

  // openIn preference (tab vs window) — macOS only
  const [openInTab, setOpenInTab] = useState(true);
  useEffect(() => {
    if (!isMac) return;
    void window.electronAPI.appState.get(AppStateKey.OpenIn).then((val) => {
      setOpenInTab(val !== 'window');
    });
  }, []);
  const handleOpenInTabToggle = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const useTab = event.target.checked;
    setOpenInTab(useTab);
    await window.electronAPI.appState.set(AppStateKey.OpenIn, useTab ? 'tab' : 'window');
  }, []);

  // Warn about unsaved comment drafts: before changing a task's state (gh#79)
  // and before closing a window/tab with the comment still unsaved (gh#89).
  const [warnOnStateChange, setWarnOnStateChange] = useState(true);
  useEffect(() => {
    void window.electronAPI.appState
      .get(AppStateKey.WarnOnTaskStateChangeWithUnsavedComment)
      .then((val) => {
        setWarnOnStateChange(val !== 'false');
      });
  }, []);
  const handleWarnOnStateChangeToggle = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const warn = event.target.checked;
      setWarnOnStateChange(warn);
      await window.electronAPI.appState.set(
        AppStateKey.WarnOnTaskStateChangeWithUnsavedComment,
        warn ? 'true' : 'false'
      );
    },
    []
  );

  const handleOutlineTocToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    void setShowOutlineToc(event.target.checked);
  };

  const handlePresetSelect = (presetId: ThemePresetId): void => {
    if (presetId === themePreset) return;
    void window.electronAPI.theme.set(presetId);
  };

  const handleFontFamilyChange = (event: SelectChangeEvent<BodyFontFamily>) => {
    void setFontFamily(event.target.value);
  };

  const handleStrikethroughToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    void setStrikethrough(event.target.checked);
  };

  const handleAutoReorderToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    void setAutoReorder(event.target.checked);
  };

  const handleNopeEnabledToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    void setNopeEnabled(event.target.checked);
  };

  const handleSpellcheckToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    void setSpellcheckEnabled(event.target.checked);
  };

  const handleShowWordCountToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    void setShowWordCount(event.target.checked);
  };

  const handleShowFolderWordCountToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    void setShowFolderWordCount(event.target.checked);
  };

  const handlePomodoroEnabledToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    void setPomodoroEnabled(event.target.checked);
  };

  const handleIncludeSubfoldersToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    void setIncludeSubfolders(event.target.checked);
  };

  const handleShowReadingTimeToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    void setShowReadingTime(event.target.checked);
  };

  const handleWpmChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = parseInt(event.target.value, 10);
    if (!isNaN(value) && value > 0) {
      void setWpm(value);
    }
  };

  const handleNumberFormatChange = (event: SelectChangeEvent<NumberFormat>) => {
    void setNumberFormat(event.target.value);
  };

  return (
    <Box>
      <Typography
        variant="h6"
        component="h3"
        sx={{
          mb: 2,
        }}
      >
        Appearance
      </Typography>

      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
          mb: 3,
        }}
      >
        Customize the look and feel of NoteCove.
      </Typography>

      <Typography
        variant="subtitle2"
        sx={{
          mb: 1.5,
        }}
      >
        Theme
      </Typography>

      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mb: 1 }}>
        {THEME_PRESETS.map((preset) => {
          const isSelected = preset.id === themePreset;
          return (
            <Box
              key={preset.id}
              component="button"
              role="button"
              aria-label={preset.name}
              aria-pressed={isSelected}
              onClick={() => handlePresetSelect(preset.id)}
              onKeyDown={(e: React.KeyboardEvent) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handlePresetSelect(preset.id);
                }
              }}
              sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 0.75,
                padding: '10px 14px',
                border: isSelected ? '2px solid' : '2px solid transparent',
                borderColor: isSelected ? 'primary.main' : 'divider',
                borderRadius: 2,
                cursor: 'pointer',
                background: 'none',
                backgroundColor: 'action.hover',
                transition: 'border-color 0.15s',
                minWidth: 80,
                '&:hover': {
                  borderColor: isSelected ? 'primary.main' : 'text.secondary',
                },
              }}
            >
              {/* Color swatch preview */}
              <Box
                sx={{
                  width: 48,
                  height: 32,
                  borderRadius: 1,
                  backgroundColor: preset.colors.backgroundDefault,
                  border: '1px solid rgba(128,128,128,0.3)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                }}
              >
                <Box
                  sx={{
                    width: 28,
                    height: 3,
                    borderRadius: 0.5,
                    backgroundColor: preset.colors.textPrimary ?? '#333333',
                    opacity: 0.85,
                  }}
                />
              </Box>
              <Typography
                variant="caption"
                sx={{
                  color: isSelected ? 'primary.main' : 'text.primary',
                  fontWeight: isSelected ? 600 : 400,
                  fontSize: '0.7rem',
                  whiteSpace: 'nowrap',
                }}
              >
                {preset.name}
              </Typography>
            </Box>
          );
        })}
      </Box>

      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
          display: 'block',
          mb: 3,
        }}
      >
        Choose a theme preset for your editor
      </Typography>

      <Box sx={{ mt: 1 }}>
        <FormControl fullWidth size="small" disabled={fontLoading}>
          <InputLabel id="font-family-label">Editor Font</InputLabel>
          <Select
            labelId="font-family-label"
            id="font-family-select"
            data-testid="font-family-select"
            value={fontFamily}
            label="Editor Font"
            onChange={handleFontFamilyChange}
          >
            {FONT_FAMILIES.map((font) => (
              <MenuItem key={font.id} value={font.id}>
                {font.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            mt: 1,
          }}
        >
          Choose the font family for editor body text
        </Typography>
      </Box>

      <Box sx={{ mt: 3 }}>
        <FormControl fullWidth size="small" disabled={pageWidthLoading}>
          <InputLabel id="default-page-width-label">Default page width</InputLabel>
          <Select
            labelId="default-page-width-label"
            id="default-page-width-select"
            data-testid="default-page-width-select"
            value={defaultWidth}
            label="Default page width"
            onChange={(event: SelectChangeEvent<'normal' | 'wide'>) => {
              void setDefaultWidth(event.target.value);
            }}
          >
            <MenuItem value="normal">Normal</MenuItem>
            <MenuItem value="wide">Wide</MenuItem>
          </Select>
        </FormControl>
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            mt: 1,
          }}
        >
          Width for notes and tasks that have no page width of their own. Use the toolbar button to
          change a single note or task.
        </Typography>
      </Box>

      <Divider sx={{ my: 3 }} />

      <Typography
        variant="subtitle1"
        sx={{
          mb: 2,
        }}
      >
        Spellcheck
      </Typography>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <FormControlLabel
          control={
            <Switch
              checked={spellcheckEnabled}
              onChange={handleSpellcheckToggle}
              disabled={spellcheckLoading}
            />
          }
          label="Enable spellcheck"
        />

        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            ml: 6,
            mt: -1,
          }}
        >
          Highlight misspelled words and show spelling suggestions in the right-click menu
        </Typography>
      </Box>

      {spellcheckEnabled && window.electronAPI && (
        <Box
          sx={{
            mt: 2,
          }}
        >
          <DictionaryManagementSection />
        </Box>
      )}

      <Divider sx={{ my: 3 }} />

      <Typography
        variant="subtitle1"
        sx={{
          mb: 2,
        }}
      >
        Checkbox Behavior
      </Typography>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <FormControlLabel
          control={
            <Switch
              checked={strikethrough}
              onChange={handleStrikethroughToggle}
              disabled={checkboxLoading}
            />
          }
          label="Strikethrough completed items"
        />

        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            ml: 6,
            mt: -1,
          }}
        >
          Apply strikethrough text style to checked and cancelled checkbox items
        </Typography>

        <FormControlLabel
          control={
            <Switch
              checked={autoReorder}
              onChange={handleAutoReorderToggle}
              disabled={checkboxLoading}
            />
          }
          label="Move completed items to bottom"
        />

        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            ml: 6,
            mt: -1,
          }}
        >
          Automatically move completed checkbox items to the bottom of their list
        </Typography>

        <FormControlLabel
          control={
            <Switch
              checked={nopeEnabled}
              onChange={handleNopeEnabledToggle}
              disabled={checkboxLoading}
            />
          }
          label="Enable nope state for checkboxes"
        />

        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            ml: 6,
            mt: -1,
          }}
        >
          Allow checkboxes to cycle through three states: unchecked, checked, and cancelled (nope)
        </Typography>
      </Box>

      <Divider sx={{ my: 3 }} />

      <Typography
        variant="subtitle1"
        sx={{
          mb: 2,
        }}
      >
        Tasks
      </Typography>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <FormControlLabel
          control={
            <Switch
              checked={warnOnStateChange}
              onChange={(e) => void handleWarnOnStateChangeToggle(e)}
            />
          }
          label="Warn about unsaved comments"
        />

        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            ml: 6,
            mt: -1,
          }}
        >
          Show a confirmation before closing a window or tab, or changing a task&apos;s state, while
          a comment, reply, or edit is still in progress
        </Typography>
      </Box>

      <Divider sx={{ my: 3 }} />

      <Typography
        variant="subtitle1"
        sx={{
          mb: 2,
        }}
      >
        Word Count
      </Typography>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <FormControlLabel
          control={
            <Switch
              checked={showWordCount}
              onChange={handleShowWordCountToggle}
              disabled={wordCountLoading}
            />
          }
          label="Show word count in status bar"
        />

        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            ml: 6,
            mt: -1,
          }}
        >
          Display current note word count in the status bar
        </Typography>

        <FormControlLabel
          control={
            <Switch
              checked={showFolderWordCount}
              onChange={handleShowFolderWordCountToggle}
              disabled={wordCountLoading}
            />
          }
          label="Show word count for current folder"
        />

        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            ml: 6,
            mt: -1,
          }}
        >
          Display total word count for the current folder in the status bar (in folder view)
        </Typography>

        <FormControlLabel
          control={
            <Switch
              checked={includeSubfolders}
              onChange={handleIncludeSubfoldersToggle}
              disabled={wordCountLoading}
            />
          }
          label="Include sub-folders in folder word count"
        />

        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            ml: 6,
            mt: -1,
          }}
        >
          Include notes from sub-folders when calculating the folder total word count
        </Typography>

        <FormControlLabel
          control={
            <Switch
              checked={showReadingTime}
              onChange={handleShowReadingTimeToggle}
              disabled={wordCountLoading}
            />
          }
          label="Show reading time estimate"
        />

        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            ml: 6,
            mt: -1,
          }}
        >
          Show estimated reading time alongside word count (based on words per minute)
        </Typography>

        {showReadingTime && (
          <Box sx={{ ml: 6, mt: 1 }}>
            <FormControl size="small" sx={{ minWidth: 160 }}>
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                  mb: 0.5,
                  display: 'block',
                }}
              >
                Reading speed (words per minute)
              </Typography>
              <input
                type="number"
                value={wpm}
                onChange={handleWpmChange}
                min={50}
                max={1000}
                aria-label="Reading speed (WPM)"
                style={{
                  padding: '4px 8px',
                  borderRadius: 4,
                  border: '1px solid rgba(128,128,128,0.4)',
                  background: 'transparent',
                  color: 'inherit',
                  width: 80,
                  fontSize: '0.875rem',
                }}
              />
            </FormControl>
          </Box>
        )}

        <Box sx={{ mt: 2 }}>
          <FormControl size="small" fullWidth disabled={wordCountLoading}>
            <InputLabel id="number-format-label">Number format</InputLabel>
            <Select<NumberFormat>
              labelId="number-format-label"
              inputProps={{ 'aria-label': 'Number format' }}
              value={numberFormat}
              label="Number format"
              onChange={handleNumberFormatChange}
            >
              <MenuItem value="system">System default</MenuItem>
              <MenuItem value="commas">Commas (1,234)</MenuItem>
              <MenuItem value="periods">Periods (1.234)</MenuItem>
            </Select>
          </FormControl>

          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              display: 'block',
              mt: 0.5,
            }}
          >
            Thousands separator style for word counts and document statistics
          </Typography>
        </Box>
      </Box>

      <Divider sx={{ my: 2 }} />

      {/* Pomodoro */}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, mb: 2 }}>
        <Typography variant="subtitle2" gutterBottom>
          Pomodoro Timer
        </Typography>

        <FormControlLabel
          control={
            <Switch
              checked={pomodoroEnabled}
              onChange={handlePomodoroEnabledToggle}
              disabled={pomodoroLoading}
            />
          }
          label="Show Pomodoro timer"
        />

        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            ml: 6,
            mt: -1,
          }}
        >
          Display the Pomodoro timer widget in the status bar
        </Typography>
      </Box>

      <Divider sx={{ my: 2 }} />

      {/* Editor outline TOC */}
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        <Typography variant="subtitle2" gutterBottom>
          Outline
        </Typography>

        <FormControlLabel
          control={
            <Switch
              checked={showOutlineToc}
              onChange={handleOutlineTocToggle}
              disabled={outlineTocLoading}
            />
          }
          label="Show outline panel by default"
        />

        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            ml: 6,
            mt: -1,
          }}
        >
          Sets the default visibility of the outline panel (when the window is wide enough). Can be
          toggled per-session with the button in the note header.
        </Typography>
      </Box>

      {isMac && (
        <>
          <Divider />
          <Box>
            <Typography variant="subtitle2" gutterBottom>
              Window Behavior
            </Typography>
            <FormControlLabel
              control={
                <Switch checked={openInTab} onChange={(e) => void handleOpenInTabToggle(e)} />
              }
              label="Open notes and tasks in a new tab"
            />
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                display: 'block',
                ml: 6,
                mt: -1,
              }}
            >
              When enabled, double-clicking a note or task opens it in a new tab. When disabled, a
              new minimal window is used instead. Right-click for both options.
            </Typography>
          </Box>
        </>
      )}
    </Box>
  );
};

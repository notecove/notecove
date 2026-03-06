/**
 * Appearance Settings Component
 *
 * Visual/theme settings:
 * - Dark mode toggle
 * - Font family selection
 * - Checkbox behavior toggles
 * - Word count display toggles
 */

import React from 'react';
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
import { useCheckboxSettings } from '../../contexts/CheckboxSettingsContext';
import { useFontSettings } from '../../contexts/FontSettingsContext';
import { useWordCountSettings } from '../../contexts/WordCountSettingsContext';
import { FONT_FAMILIES, type BodyFontFamily } from '@notecove/shared';

export interface AppearanceSettingsProps {
  themeMode: 'light' | 'dark';
  onThemeChange: (mode: 'light' | 'dark') => void;
}

export const AppearanceSettings: React.FC<AppearanceSettingsProps> = ({
  themeMode,
  onThemeChange: _onThemeChange, // kept for backward compatibility but not used
}) => {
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

  const {
    showWordCount,
    includeSubfolders,
    setShowWordCount,
    setIncludeSubfolders,
    isLoading: wordCountLoading,
  } = useWordCountSettings();

  const handleDarkModeToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    const newMode = event.target.checked ? 'dark' : 'light';
    // Use IPC to set theme - this broadcasts to all windows
    void window.electronAPI.theme.set(newMode);
  };

  const handleFontFamilyChange = (event: SelectChangeEvent<BodyFontFamily>) => {
    void setFontFamily(event.target.value as BodyFontFamily);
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

  const handleShowWordCountToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    void setShowWordCount(event.target.checked);
  };

  const handleIncludeSubfoldersToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    void setIncludeSubfolders(event.target.checked);
  };

  return (
    <Box>
      <Typography variant="h6" mb={2}>
        Appearance
      </Typography>

      <Typography variant="body2" color="text.secondary" mb={3}>
        Customize the look and feel of NoteCove.
      </Typography>

      <FormControlLabel
        control={<Switch checked={themeMode === 'dark'} onChange={handleDarkModeToggle} />}
        label="Dark Mode"
      />

      <Typography variant="caption" color="text.secondary" display="block" mt={1}>
        Enable dark theme for reduced eye strain in low-light environments
      </Typography>

      <Box sx={{ mt: 3 }}>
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
        <Typography variant="caption" color="text.secondary" display="block" mt={1}>
          Choose the font family for editor body text
        </Typography>
      </Box>

      <Divider sx={{ my: 3 }} />

      <Typography variant="subtitle1" mb={2}>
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

        <Typography variant="caption" color="text.secondary" display="block" ml={6} mt={-1}>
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

        <Typography variant="caption" color="text.secondary" display="block" ml={6} mt={-1}>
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

        <Typography variant="caption" color="text.secondary" display="block" ml={6} mt={-1}>
          Allow checkboxes to cycle through three states: unchecked, checked, and cancelled (nope)
        </Typography>
      </Box>

      <Divider sx={{ my: 3 }} />

      <Typography variant="subtitle1" mb={2}>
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

        <Typography variant="caption" color="text.secondary" display="block" ml={6} mt={-1}>
          Display current note word count (and folder total in folder view) in the status bar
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

        <Typography variant="caption" color="text.secondary" display="block" ml={6} mt={-1}>
          Include notes from sub-folders when calculating the folder total word count
        </Typography>
      </Box>
    </Box>
  );
};

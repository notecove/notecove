/**
 * BibTeX Settings Component
 *
 * Per-SD BibTeX file path configuration. When a path is set, the file is
 * watched for automatic import and used as the export target.
 */

import React, { useEffect, useState, useCallback } from 'react';
import {
  Box,
  Typography,
  TextField,
  Button,
  IconButton,
  CircularProgress,
  Alert,
  Paper,
  Stack,
  Tooltip,
  MenuItem,
} from '@mui/material';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import ClearIcon from '@mui/icons-material/Clear';
import SaveIcon from '@mui/icons-material/Save';
import RefreshIcon from '@mui/icons-material/Refresh';
import { isElectron } from '../../utils/platform';

const CITATION_STYLES = [
  { value: 'apa', label: 'APA' },
  { value: 'mla', label: 'MLA' },
  { value: 'chicago', label: 'Chicago' },
  { value: 'numeric', label: 'Numeric' },
] as const;

interface SDbibtexEntry {
  sdId: string;
  sdName: string;
  currentPath: string | null;
  draftPath: string;
  citationStyle: string;
  draftStyle: string;
  saving: boolean;
  saved: boolean;
  reloading: boolean;
  reloaded: boolean;
}

interface BibTeXSettingsProps {
  onOpenReferenceLibrary?: (() => void) | undefined;
}

export const BibTeXSettings: React.FC<BibTeXSettingsProps> = ({ onOpenReferenceLibrary }) => {
  const [entries, setEntries] = useState<SDbibtexEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isElectron()) return;

    void (async () => {
      try {
        const sds = await window.electronAPI.sd.list();
        const settled = await Promise.all(
          sds.map(async (sd) => {
            const { bibPath, citationStyle } = await window.electronAPI.bibtex.getSettings(sd.id);
            return {
              sdId: sd.id,
              sdName: sd.name,
              currentPath: bibPath,
              draftPath: bibPath ?? '',
              citationStyle: citationStyle ?? 'apa',
              draftStyle: citationStyle ?? 'apa',
              saving: false,
              saved: false,
              reloading: false,
              reloaded: false,
            };
          })
        );
        setEntries(settled);
      } catch (err) {
        setError(String(err));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const updateDraft = useCallback((sdId: string, value: string) => {
    setEntries((prev) =>
      prev.map((e) => (e.sdId === sdId ? { ...e, draftPath: value, saved: false } : e))
    );
  }, []);

  const updateDraftStyle = useCallback((sdId: string, value: string) => {
    setEntries((prev) =>
      prev.map((e) => (e.sdId === sdId ? { ...e, draftStyle: value, saved: false } : e))
    );
  }, []);

  const handleBrowse = useCallback(async (sdId: string, currentDraft: string) => {
    const selected = await window.electronAPI.bibtex.selectFile(currentDraft || undefined);
    if (selected) {
      setEntries((prev) =>
        prev.map((e) => (e.sdId === sdId ? { ...e, draftPath: selected, saved: false } : e))
      );
    }
  }, []);

  const handleSave = useCallback(async (sdId: string, draftPath: string, draftStyle: string) => {
    const trimmed = draftPath.trim();
    setEntries((prev) =>
      prev.map((e) => (e.sdId === sdId ? { ...e, saving: true, saved: false } : e))
    );
    try {
      const pathToSave = trimmed === '' ? null : trimmed;
      await window.electronAPI.bibtex.setSettings(sdId, pathToSave, draftStyle);
      setEntries((prev) =>
        prev.map((e) =>
          e.sdId === sdId
            ? {
                ...e,
                currentPath: pathToSave,
                draftPath: pathToSave ?? '',
                citationStyle: draftStyle,
                draftStyle,
                saving: false,
                saved: true,
              }
            : e
        )
      );
    } catch {
      setEntries((prev) => prev.map((e) => (e.sdId === sdId ? { ...e, saving: false } : e)));
    }
  }, []);

  const handleClear = useCallback(async (sdId: string) => {
    setEntries((prev) =>
      prev.map((e) => (e.sdId === sdId ? { ...e, saving: true, saved: false } : e))
    );
    try {
      await window.electronAPI.bibtex.setSettings(sdId, null);
      setEntries((prev) =>
        prev.map((e) =>
          e.sdId === sdId
            ? { ...e, currentPath: null, draftPath: '', saving: false, saved: true }
            : e
        )
      );
    } catch {
      setEntries((prev) => prev.map((e) => (e.sdId === sdId ? { ...e, saving: false } : e)));
    }
  }, []);

  const handleReload = useCallback(async (sdId: string) => {
    setEntries((prev) =>
      prev.map((e) => (e.sdId === sdId ? { ...e, reloading: true, reloaded: false } : e))
    );
    try {
      await window.electronAPI.bibtex.reload(sdId);
      setEntries((prev) =>
        prev.map((e) => (e.sdId === sdId ? { ...e, reloading: false, reloaded: true } : e))
      );
    } catch {
      setEntries((prev) => prev.map((e) => (e.sdId === sdId ? { ...e, reloading: false } : e)));
    }
  }, []);

  if (loading) {
    return (
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          p: 4,
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  if (error) {
    return <Alert severity="error">{error}</Alert>;
  }

  return (
    <Box>
      <Typography variant="h6" component="h3" gutterBottom>
        BibTeX Integration
      </Typography>
      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
          mb: 3,
        }}
      >
        Link a <code>.bib</code> file to each storage space. NoteCove will automatically import
        references when the file changes and keep it in sync when you edit references.
      </Typography>

      {entries.length === 0 && <Alert severity="info">No storage spaces configured.</Alert>}

      <Stack spacing={2}>
        {entries.map((entry) => (
          <Paper key={entry.sdId} variant="outlined" sx={{ p: 2 }}>
            <Typography
              variant="subtitle2"
              sx={{
                mb: 1.5,
              }}
            >
              {entry.sdName}
            </Typography>
            <Box
              sx={{
                display: 'flex',
                gap: 1,
                alignItems: 'flex-start',
                flexWrap: 'wrap',
              }}
            >
              <TextField
                fullWidth
                size="small"
                label=".bib file path"
                placeholder="No file configured"
                value={entry.draftPath}
                onChange={(e) => updateDraft(entry.sdId, e.target.value)}
                helperText={
                  entry.saved
                    ? 'Saved.'
                    : entry.currentPath !== null && entry.draftPath !== entry.currentPath
                      ? 'Unsaved changes'
                      : ' '
                }
                slotProps={{
                  formHelperText: {
                    sx: { color: entry.saved ? 'success.main' : 'warning.main' },
                  },
                }}
              />
              <TextField
                select
                size="small"
                label="Citation style"
                value={entry.draftStyle}
                onChange={(e) => updateDraftStyle(entry.sdId, e.target.value)}
                sx={{ minWidth: 120 }}
              >
                {CITATION_STYLES.map((s) => (
                  <MenuItem key={s.value} value={s.value}>
                    {s.label}
                  </MenuItem>
                ))}
              </TextField>
              <Tooltip title="Browse…">
                <IconButton
                  size="small"
                  onClick={() => void handleBrowse(entry.sdId, entry.draftPath)}
                  disabled={entry.saving}
                >
                  <FolderOpenIcon fontSize="small" />
                </IconButton>
              </Tooltip>
              <Tooltip title="Save">
                <span>
                  <IconButton
                    size="small"
                    color="primary"
                    onClick={() => void handleSave(entry.sdId, entry.draftPath, entry.draftStyle)}
                    disabled={
                      entry.saving ||
                      (entry.draftPath === (entry.currentPath ?? '') &&
                        entry.draftStyle === entry.citationStyle)
                    }
                  >
                    {entry.saving ? <CircularProgress size={16} /> : <SaveIcon fontSize="small" />}
                  </IconButton>
                </span>
              </Tooltip>
              {entry.currentPath !== null && (
                <Tooltip title={entry.reloaded ? 'Reloaded' : 'Reload from file'}>
                  <span>
                    <IconButton
                      size="small"
                      onClick={() => void handleReload(entry.sdId)}
                      disabled={entry.reloading}
                    >
                      {entry.reloading ? (
                        <CircularProgress size={16} />
                      ) : (
                        <RefreshIcon
                          fontSize="small"
                          color={entry.reloaded ? 'success' : 'inherit'}
                        />
                      )}
                    </IconButton>
                  </span>
                </Tooltip>
              )}
              {entry.currentPath !== null && (
                <Tooltip title="Clear">
                  <IconButton
                    size="small"
                    onClick={() => void handleClear(entry.sdId)}
                    disabled={entry.saving}
                  >
                    <ClearIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              )}
            </Box>
            {entry.currentPath !== null && entry.draftPath === entry.currentPath && (
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Watching: {entry.currentPath}
              </Typography>
            )}
          </Paper>
        ))}
      </Stack>

      {entries.length > 0 && (
        <Box
          sx={{
            mt: 3,
            display: 'flex',
            gap: 1.5,
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
          <Button
            variant="contained"
            onClick={() => {
              entries.forEach((e) => {
                if (e.draftPath !== (e.currentPath ?? '') || e.draftStyle !== e.citationStyle) {
                  void handleSave(e.sdId, e.draftPath, e.draftStyle);
                }
              });
            }}
            disabled={entries.every(
              (e) =>
                (e.draftPath === (e.currentPath ?? '') && e.draftStyle === e.citationStyle) ||
                e.saving
            )}
          >
            Save All
          </Button>
          {onOpenReferenceLibrary && (
            <Button variant="outlined" onClick={onOpenReferenceLibrary}>
              View Reference Library
            </Button>
          )}
        </Box>
      )}
    </Box>
  );
};

/**
 * SaveAsSmartFolderDialog Component
 *
 * Small sub-dialog for naming and saving a smart folder from the
 * Advanced Search dialog's current filter/sort configuration.
 */

import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Box,
  ToggleButton,
  ToggleButtonGroup,
  CircularProgress,
  Alert,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Typography,
} from '@mui/material';
import FolderIcon from '@mui/icons-material/Folder';
import StarIcon from '@mui/icons-material/Star';
import FlagIcon from '@mui/icons-material/Flag';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import ArchiveIcon from '@mui/icons-material/Archive';
import InboxIcon from '@mui/icons-material/Inbox';
import LocalOfferIcon from '@mui/icons-material/LocalOffer';
import BookmarkIcon from '@mui/icons-material/Bookmark';
import BoltIcon from '@mui/icons-material/Bolt';
import FilterAltIcon from '@mui/icons-material/FilterAlt';
import type { FilterConfig, SortConfig, SmartFolderIcon } from '@notecove/shared';
import { SMART_FOLDER_NAME_MAX_LENGTH } from '@notecove/shared';

interface SDInfo {
  id: string;
  name: string;
}

interface SaveAsSmartFolderDialogProps {
  open: boolean;
  onClose: () => void;
  filter: FilterConfig;
  sort: SortConfig;
  defaultSdId: string;
  onSaved?: (smartFolderId: string) => void;
}

const ICON_MAP: Record<SmartFolderIcon, React.ReactElement> = {
  folder: <FolderIcon />,
  star: <StarIcon />,
  flag: <FlagIcon />,
  clock: <AccessTimeIcon />,
  archive: <ArchiveIcon />,
  inbox: <InboxIcon />,
  tag: <LocalOfferIcon />,
  bookmark: <BookmarkIcon />,
  lightning: <BoltIcon />,
  filter: <FilterAltIcon />,
};

const ICON_KEYS = Object.keys(ICON_MAP) as SmartFolderIcon[];

export const SaveAsSmartFolderDialog: React.FC<SaveAsSmartFolderDialogProps> = ({
  open,
  onClose,
  filter,
  sort,
  defaultSdId,
  onSaved,
}) => {
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<SmartFolderIcon>('filter');
  const [selectedSdId, setSelectedSdId] = useState(defaultSdId);
  const [sdList, setSdList] = useState<SDInfo[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load SD list
  useEffect(() => {
    if (!open) return;
    setName('');
    setIcon('filter');
    setSelectedSdId(defaultSdId);
    setError(null);

    void (async () => {
      try {
        const list = await window.electronAPI.sd.list();
        setSdList(list.map((s) => ({ id: s.id, name: s.name })));
      } catch {
        // SD selector won't show
      }
    })();
  }, [open, defaultSdId]);

  const handleSave = async () => {
    if (!name.trim()) return;

    setSaving(true);
    setError(null);

    try {
      const result = await window.electronAPI.smartFolder.create(
        selectedSdId,
        name.trim(),
        icon,
        filter,
        sort
      );
      onSaved?.(result.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create smart folder');
    } finally {
      setSaving(false);
    }
  };

  const canSave = name.trim().length > 0 && !saving;
  const showSdDropdown = sdList.length >= 2;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Save as Smart Folder</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          {error && (
            <Alert severity="error" onClose={() => setError(null)}>
              {error}
            </Alert>
          )}

          <TextField
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            // Opened by a user action; moving focus to the field is the expected behavior
            // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
            autoFocus
            fullWidth
            required
            disabled={saving}
            slotProps={{ htmlInput: { maxLength: SMART_FOLDER_NAME_MAX_LENGTH } }}
          />

          {showSdDropdown && (
            <FormControl size="small" fullWidth>
              <InputLabel id="save-sd-selector-label">Storage Directory</InputLabel>
              <Select
                labelId="save-sd-selector-label"
                label="Storage Directory"
                value={selectedSdId}
                onChange={(e) => setSelectedSdId(e.target.value)}
                disabled={saving}
              >
                {sdList.map((sd) => (
                  <MenuItem key={sd.id} value={sd.id}>
                    {sd.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}

          {!showSdDropdown && sdList.length === 1 && (
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              Storage Directory: <strong>{sdList[0]!.name}</strong>
            </Typography>
          )}

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
              Icon
            </Typography>
            <ToggleButtonGroup
              value={icon}
              exclusive
              onChange={(_, newIcon) => {
                if (newIcon) setIcon(newIcon as SmartFolderIcon);
              }}
              size="small"
              sx={{ flexWrap: 'wrap' }}
            >
              {ICON_KEYS.map((key) => (
                <ToggleButton key={key} value={key} aria-label={`icon-${key}`}>
                  {ICON_MAP[key]}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Box>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button
          onClick={() => void handleSave()}
          variant="contained"
          disabled={!canSave}
          startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          Create
        </Button>
      </DialogActions>
    </Dialog>
  );
};

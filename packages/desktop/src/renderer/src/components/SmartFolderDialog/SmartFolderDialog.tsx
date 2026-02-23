/**
 * SmartFolderDialog Component
 *
 * Dialog for creating and editing smart folders.
 * Contains name input, icon picker, and tabbed Filters/Sort sections.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Box,
  Tab,
  Tabs,
  ToggleButton,
  ToggleButtonGroup,
  CircularProgress,
  Alert,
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
import {
  DEFAULT_FILTER_CONFIG,
  DEFAULT_SORT_CONFIG,
  SMART_FOLDER_NAME_MAX_LENGTH,
} from '@notecove/shared';
import { FilterBuilder } from './FilterBuilder';
import { SortBuilder } from './SortBuilder';

interface SmartFolderDialogProps {
  open: boolean;
  mode: 'create' | 'edit';
  smartFolderId?: string;
  sdId: string;
  onClose: () => void;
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

export const SmartFolderDialog: React.FC<SmartFolderDialogProps> = ({
  open,
  mode,
  smartFolderId,
  sdId,
  onClose,
  onSaved,
}) => {
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<SmartFolderIcon>('filter');
  const [filter, setFilter] = useState<FilterConfig>({ ...DEFAULT_FILTER_CONFIG });
  const [sort, setSort] = useState<SortConfig>({ ...DEFAULT_SORT_CONFIG });
  const [activeTab, setActiveTab] = useState(0);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset form on open
  useEffect(() => {
    if (!open) return;

    if (mode === 'create') {
      setName('');
      setIcon('filter');
      setFilter({ ...DEFAULT_FILTER_CONFIG });
      setSort({ ...DEFAULT_SORT_CONFIG });
      setActiveTab(0);
      setError(null);
      setLoading(false);
    }
  }, [open, mode]);

  // Load existing smart folder in edit mode
  useEffect(() => {
    if (!open || mode !== 'edit' || !smartFolderId) return;

    let isActive = true;

    const loadData = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await window.electronAPI.smartFolder.get(smartFolderId);
        if (!data || !isActive) return;

        setName(data.name);
        setIcon(data.icon as SmartFolderIcon);
        setFilter(JSON.parse(data.filterJson) as FilterConfig);
        setSort(JSON.parse(data.sortJson) as SortConfig);
      } catch (err) {
        if (isActive) {
          setError(err instanceof Error ? err.message : 'Failed to load smart folder');
        }
      } finally {
        if (isActive) setLoading(false);
      }
    };

    void loadData();
    return () => {
      isActive = false;
    };
  }, [open, mode, smartFolderId]);

  const handleSave = useCallback(async () => {
    if (!name.trim()) return;

    setSaving(true);
    setError(null);

    try {
      if (mode === 'create') {
        const result = await window.electronAPI.smartFolder.create(
          sdId,
          name.trim(),
          icon,
          filter,
          sort
        );
        onSaved?.(result.id);
      } else if (smartFolderId) {
        await window.electronAPI.smartFolder.update(smartFolderId, sdId, {
          name: name.trim(),
          icon,
          filter,
          sort,
        });
        onSaved?.(smartFolderId);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save smart folder');
    } finally {
      setSaving(false);
    }
  }, [name, icon, filter, sort, mode, smartFolderId, sdId, onSaved, onClose]);

  const canSave = name.trim().length > 0 && !saving && !loading;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>{mode === 'create' ? 'Create Smart Folder' : 'Edit Smart Folder'}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          {error && (
            <Alert severity="error" onClose={() => setError(null)}>
              {error}
            </Alert>
          )}

          {loading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
              <CircularProgress />
            </Box>
          ) : (
            <>
              {/* Name */}
              <TextField
                label="Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
                fullWidth
                required
                disabled={saving}
                inputProps={{ maxLength: SMART_FOLDER_NAME_MAX_LENGTH }}
              />

              {/* Icon Picker */}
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

              {/* Tabs */}
              <Tabs value={activeTab} onChange={(_, tab) => setActiveTab(tab)}>
                <Tab label="Filters" />
                <Tab label="Sort" />
              </Tabs>

              {/* Tab Panels */}
              {activeTab === 0 && <FilterBuilder value={filter} onChange={setFilter} sdId={sdId} />}
              {activeTab === 1 && <SortBuilder value={sort} onChange={setSort} />}
            </>
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button
          onClick={() => {
            void handleSave();
          }}
          variant="contained"
          disabled={!canSave}
          startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          {mode === 'create' ? 'Create' : 'Save'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

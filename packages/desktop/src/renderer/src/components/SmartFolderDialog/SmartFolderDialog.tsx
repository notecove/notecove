/**
 * SmartFolderDialog Component
 *
 * Dialog for creating and editing smart folders.
 * Contains name input, icon picker, SD selector (create mode, multi-SD only),
 * and tabbed Filters/Sort sections.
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
import {
  DEFAULT_FILTER_CONFIG,
  DEFAULT_SORT_CONFIG,
  SMART_FOLDER_NAME_MAX_LENGTH,
} from '@notecove/shared';
import { FilterBuilder } from './FilterBuilder';
import { SortBuilder } from './SortBuilder';

interface SDInfo {
  id: string;
  name: string;
}

interface SmartFolderDialogProps {
  open: boolean;
  mode: 'create' | 'edit';
  smartFolderId?: string;
  /** Default SD to use in create mode; locked SD shown in edit mode. */
  defaultSdId: string;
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
  defaultSdId,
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

  // SD selector state
  const [selectedSdId, setSelectedSdId] = useState<string>(defaultSdId);
  const [sdList, setSdList] = useState<SDInfo[]>([]);
  // Derive the display name from sdList (works for both create and edit modes)
  const selectedSdName = sdList.find((s) => s.id === selectedSdId)?.name ?? null;

  // Load SD list (used for the create-mode dropdown)
  useEffect(() => {
    if (!open) return;
    const load = async () => {
      try {
        const list = await window.electronAPI.sd.list();
        setSdList(list.map((s) => ({ id: s.id, name: s.name })));
      } catch {
        // Silently fail — SD selector just won't show
      }
    };
    void load();
  }, [open]);

  // Reset form on open (create mode)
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
      setSelectedSdId(defaultSdId);
    }
  }, [open, mode, defaultSdId]);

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
        // selectedSdId drives the read-only SD name display via selectedSdName derived value
        setSelectedSdId(data.sdId);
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

  const handleSdChange = (newSdId: string) => {
    setSelectedSdId(newSdId);
    // Reset folder scope to "all folders" — previous selections belong to the old SD
    setFilter((prev) => ({ ...prev, folderIds: null }));
  };

  const handleSave = useCallback(async () => {
    if (!name.trim()) return;

    setSaving(true);
    setError(null);

    try {
      if (mode === 'create') {
        const result = await window.electronAPI.smartFolder.create(
          selectedSdId,
          name.trim(),
          icon,
          filter,
          sort
        );
        onSaved?.(result.id);
      } else if (smartFolderId) {
        await window.electronAPI.smartFolder.update(smartFolderId, selectedSdId, {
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
  }, [name, icon, filter, sort, mode, smartFolderId, selectedSdId, onSaved, onClose]);

  const canSave = name.trim().length > 0 && !saving && !loading;
  // Show dropdown when creating with multiple SDs; show read-only label when creating with 1 SD or editing
  const showSdDropdown = mode === 'create' && sdList.length >= 2;
  const showSdLabel = !showSdDropdown && selectedSdName !== null;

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
                // Opened by a user action; moving focus to the field is the expected behavior
                // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
                autoFocus
                fullWidth
                required
                disabled={saving}
                slotProps={{ htmlInput: { maxLength: SMART_FOLDER_NAME_MAX_LENGTH } }}
              />

              {/* SD Selector — create mode, multi-SD only */}
              {showSdDropdown && (
                <FormControl size="small" fullWidth>
                  <InputLabel id="sd-selector-label">Storage Directory</InputLabel>
                  <Select
                    labelId="sd-selector-label"
                    label="Storage Directory"
                    value={selectedSdId}
                    onChange={(e) => handleSdChange(e.target.value)}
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

              {/* SD read-only label — single-SD create mode, or edit mode */}
              {showSdLabel && (
                <Typography
                  variant="body2"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  Storage Directory: <strong>{selectedSdName}</strong>
                </Typography>
              )}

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
              {activeTab === 0 && (
                <FilterBuilder value={filter} onChange={setFilter} sdId={selectedSdId} />
              )}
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

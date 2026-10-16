/**
 * CreateProjectDialog Component
 *
 * Dialog for creating new projects with:
 * - Name input
 * - Slug prefix (auto-generated from name, editable)
 * - Storage Directory selector
 * - Description (optional)
 * - Default folder selector (optional)
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Box,
  Typography,
  CircularProgress,
  Alert,
  type SelectChangeEvent,
} from '@mui/material';
import { FolderPickerDialog } from '../FolderPickerDialog/FolderPickerDialog';
import type { FolderData, SDFolders } from '../FolderPickerDialog/FolderPickerList';

interface StorageDirectory {
  id: string;
  name: string;
}

interface CreateProjectDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated?: () => void;
  /** Pre-select a storage directory */
  defaultSdId?: string;
}

/**
 * Generate a slug prefix from project name.
 * Takes first letter of each word, uppercase, max 4 chars.
 */
function generateSlugPrefix(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length === 1 && words[0]) {
    // Single word - take first 3-4 letters
    return words[0].slice(0, 4).toUpperCase();
  }
  // Multiple words - take first letter of each
  return words
    .slice(0, 4)
    .map((w) => w.charAt(0))
    .join('')
    .toUpperCase();
}

export const CreateProjectDialog: React.FC<CreateProjectDialogProps> = ({
  open,
  onClose,
  onCreated,
  defaultSdId,
}) => {
  const [name, setName] = useState('');
  const [slugPrefix, setSlugPrefix] = useState('');
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [sdId, setSdId] = useState(defaultSdId ?? '');
  const [description, setDescription] = useState('');
  const [defaultFolderId, setDefaultFolderId] = useState<string>('');

  const [sds, setSds] = useState<StorageDirectory[]>([]);
  const [folders, setFolders] = useState<FolderData[]>([]);
  const [loadingSds, setLoadingSds] = useState(true);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load storage directories
  useEffect(() => {
    if (!open) return;

    const loadSds = async () => {
      try {
        setLoadingSds(true);
        const sdList = await window.electronAPI.sd.list();
        setSds(sdList);
        // Auto-select first SD if none selected
        if (!sdId && sdList.length > 0 && sdList[0]) {
          setSdId(sdList[0].id);
        }
      } catch (err) {
        console.error('Failed to load SDs:', err);
        setError('Failed to load Storage Directories');
      } finally {
        setLoadingSds(false);
      }
    };

    void loadSds();
  }, [open, sdId]);

  // Load folders when SD changes
  useEffect(() => {
    if (!sdId) {
      setFolders([]);
      return;
    }

    const loadFolders = async () => {
      try {
        setLoadingFolders(true);
        const folderList = await window.electronAPI.folder.list(sdId);
        setFolders(folderList.filter((f) => !f.deleted));
      } catch (err) {
        console.error('Failed to load folders:', err);
      } finally {
        setLoadingFolders(false);
      }
    };

    void loadFolders();
  }, [sdId]);

  // Auto-generate slug from name
  useEffect(() => {
    if (!slugManuallyEdited && name) {
      setSlugPrefix(generateSlugPrefix(name));
    }
  }, [name, slugManuallyEdited]);

  // Reset form when dialog opens
  useEffect(() => {
    if (open) {
      setName('');
      setSlugPrefix('');
      setSlugManuallyEdited(false);
      setSdId(defaultSdId ?? '');
      setDescription('');
      setDefaultFolderId('');
      setFolderPickerOpen(false);
      setError(null);
    }
  }, [open, defaultSdId]);

  const handleNameChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setName(e.target.value);
  }, []);

  const handleSlugChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setSlugPrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
    setSlugManuallyEdited(true);
  }, []);

  const handleSdChange = useCallback((e: SelectChangeEvent) => {
    setSdId(e.target.value);
    setDefaultFolderId(''); // Reset folder when SD changes
  }, []);

  const handleCreate = useCallback(async () => {
    if (!name.trim() || !slugPrefix.trim() || !sdId) return;

    setCreating(true);
    setError(null);

    try {
      await window.electronAPI.project.create({
        name: name.trim(),
        slugPrefix: slugPrefix.trim(),
        sdId,
        description: description.trim() || null,
        defaultFolderId: defaultFolderId || null,
      });

      onCreated?.();
      onClose();
    } catch (err) {
      console.error('Failed to create project:', err);
      // Strip Electron IPC error wrapper: "Error invoking remote method '...': Error: <actual>"
      let message = err instanceof Error ? err.message : 'Failed to create project';
      const ipcPrefix = /^Error invoking remote method '[^']+': Error: /;
      message = message.replace(ipcPrefix, '');

      if (message.includes('UNIQUE') || /already in use/i.test(message)) {
        setError('A project with this slug prefix already exists');
      } else {
        setError(message);
      }
    } finally {
      setCreating(false);
    }
  }, [name, slugPrefix, sdId, description, defaultFolderId, onCreated, onClose]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey && name.trim() && slugPrefix.trim() && sdId) {
        e.preventDefault();
        void handleCreate();
      }
    },
    [handleCreate, name, slugPrefix, sdId]
  );

  const sdFolders = useMemo<SDFolders[]>(
    () => [{ sdId, sdName: sds.find((sd) => sd.id === sdId)?.name ?? sdId, folders }],
    [sdId, sds, folders]
  );

  const canCreate = name.trim().length > 0 && slugPrefix.trim().length > 0 && sdId && !creating;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      aria-labelledby="create-project-dialog-title"
    >
      <DialogTitle id="create-project-dialog-title">Create Project</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          {error && (
            <Alert
              severity="error"
              onClose={() => {
                setError(null);
              }}
            >
              {error}
            </Alert>
          )}

          {/* Name Field */}
          <TextField
            label="Project Name"
            value={name}
            onChange={handleNameChange}
            onKeyDown={handleKeyDown}
            // Opened by a user action; moving focus to the field is the expected behavior
            // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
            autoFocus
            fullWidth
            required
            placeholder="e.g., Website Redesign"
            disabled={creating}
          />

          {/* Slug Prefix Field */}
          <TextField
            label="Slug Prefix"
            value={slugPrefix}
            onChange={handleSlugChange}
            onKeyDown={handleKeyDown}
            fullWidth
            required
            placeholder="e.g., WEB"
            disabled={creating}
            helperText="Used for task IDs (e.g., WEB-asd, WEB-wyz). Auto-generated from name."
            slotProps={{ htmlInput: { maxLength: 6 } }}
          />

          {/* Storage Directory Selector */}
          <FormControl fullWidth required disabled={creating || loadingSds}>
            <InputLabel id="sd-select-label">Storage Directory</InputLabel>
            <Select
              labelId="sd-select-label"
              value={sdId}
              label="Storage Directory"
              onChange={handleSdChange}
            >
              {loadingSds ? (
                <MenuItem value="" disabled>
                  <CircularProgress size={20} sx={{ mr: 1 }} />
                  Loading...
                </MenuItem>
              ) : sds.length === 0 ? (
                <MenuItem value="" disabled>
                  No Storage Directories available
                </MenuItem>
              ) : (
                sds.map((sd) => (
                  <MenuItem key={sd.id} value={sd.id}>
                    {sd.name}
                  </MenuItem>
                ))
              )}
            </Select>
          </FormControl>

          {/* Description Field */}
          <TextField
            label="Description (optional)"
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
            }}
            fullWidth
            multiline
            rows={2}
            placeholder="Brief description of the project"
            disabled={creating}
          />

          {/* Default Folder Selector */}
          <Box>
            <Typography
              id="default-folder-label"
              variant="body2"
              sx={{ color: 'text.secondary', mb: 0.5 }}
            >
              Default Folder (optional)
            </Typography>
            <Button
              variant="outlined"
              id="default-folder-button"
              aria-labelledby="default-folder-label default-folder-button"
              disabled={creating || loadingFolders || !sdId}
              onClick={() => {
                setFolderPickerOpen(true);
              }}
              sx={{ textTransform: 'none', justifyContent: 'flex-start', width: '100%' }}
            >
              {loadingFolders ? (
                <CircularProgress size={14} />
              ) : defaultFolderId ? (
                (folders.find((f) => f.id === defaultFolderId)?.name ?? 'Unknown folder')
              ) : (
                <Typography component="span" variant="body2" sx={{ color: 'text.secondary' }}>
                  None
                </Typography>
              )}
            </Button>
            <Typography
              variant="caption"
              sx={{ color: 'text.secondary', mt: 0.5, display: 'block' }}
            >
              New tasks will be created in this folder by default
            </Typography>
          </Box>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={creating}>
          Cancel
        </Button>
        <Button
          onClick={() => {
            void handleCreate();
          }}
          variant="contained"
          disabled={!canCreate}
          startIcon={creating ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          {creating ? 'Creating...' : 'Create'}
        </Button>
      </DialogActions>
      <FolderPickerDialog
        open={folderPickerOpen}
        onClose={() => {
          setFolderPickerOpen(false);
        }}
        onConfirm={(_sdId, folderId) => {
          setDefaultFolderId(folderId ?? '');
          setFolderPickerOpen(false);
        }}
        title="Default Folder"
        confirmLabel="Select"
        folders={sdFolders}
        preSelectedSdId={sdId}
        preSelectedFolderId={defaultFolderId || null}
      />
    </Dialog>
  );
};

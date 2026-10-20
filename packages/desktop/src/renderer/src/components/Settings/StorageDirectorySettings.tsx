/**
 * Storage Directory Settings Component
 *
 * Manages Storage Directories (SDs):
 * - List all configured SDs
 * - Add new SD
 * - Remove SD (with confirmation)
 * - Set active SD
 * - Display active indicator
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
  IconButton,
  Button,
  Chip,
  Typography,
  Checkbox,
  Dialog,
  FormControlLabel,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Alert,
  CircularProgress,
  ButtonGroup,
  Menu,
  MenuItem,
  Snackbar,
} from '@mui/material';
import { BetaChip } from './BetaChip';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import FolderIcon from '@mui/icons-material/Folder';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CloudIcon from '@mui/icons-material/Cloud';
import EditIcon from '@mui/icons-material/Edit';
import LockIcon from '@mui/icons-material/Lock';
import LockOpenIcon from '@mui/icons-material/LockOpen';
import SettingsIcon from '@mui/icons-material/Settings';
import { ConvertStorageDialog } from './ConvertStorageDialog';
import { PendingCleanupList } from './PendingCleanupList';
import { OrphanSdCleanupDialog } from './OrphanSdCleanupDialog';
import { ENCRYPTION_BETA } from '@notecove/shared';
import { SdEncryptionDialog } from './SdEncryptionDialog';
import {
  AttachEncryptedFields,
  emptyAttachInput,
  isAttachInputValid,
  toAttachOptions,
} from './AttachEncryptedFields';
import {
  EncryptionFields,
  emptyEncryptionInput,
  isEncryptionInputValid,
  toEncryptionOptions,
} from './EncryptionFields';
import { RecoveryKeyPanel } from './RecoveryKeyPanel';
import { useProfileMode } from '../../contexts/ProfileModeContext';

interface StorageDirectory {
  id: string;
  name: string;
  path: string;
  created: number;
  isActive: boolean;
  encrypted?: boolean;
}

/** True when the encryption beta warning needs no (more) acknowledgement. */
const isBetaAcknowledged = (enc: { betaAcknowledged: boolean }): boolean =>
  !ENCRYPTION_BETA || enc.betaAcknowledged;

export interface AttachSuggestion {
  name: string;
  path: string;
}

export const StorageDirectorySettings: React.FC<{ attachSuggestion?: AttachSuggestion | null }> = ({
  attachSuggestion = null,
}) => {
  const [sds, setSds] = useState<StorageDirectory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false);
  const [sdToRemove, setSdToRemove] = useState<StorageDirectory | null>(null);
  const [newSdName, setNewSdName] = useState('');
  const [newSdPath, setNewSdPath] = useState('');
  const [newSdIsExisting, setNewSdIsExisting] = useState(false);
  // Set when the chosen folder is an existing *encrypted* storage space
  const [existingEnc, setExistingEnc] = useState<{ path: string; keysPresent: boolean } | null>(
    null
  );
  const [attachInput, setAttachInput] = useState(emptyAttachInput());
  const [encryptNew, setEncryptNew] = useState(false);
  const [newSdEnc, setNewSdEnc] = useState(emptyEncryptionInput());
  const [newSdRecoveryKey, setNewSdRecoveryKey] = useState<string | null>(null);
  const [newSdKeySaved, setNewSdKeySaved] = useState(false);
  const [cloudPaths, setCloudPaths] = useState<Record<string, string>>({});
  const { mode: profileMode } = useProfileMode();

  // Context menu state for SD items
  const [contextMenu, setContextMenu] = useState<{
    anchorEl: HTMLElement;
    sd: StorageDirectory;
  } | null>(null);

  // Rename dialog state
  const [convertSd, setConvertSd] = useState<StorageDirectory | null>(null);
  const [pendingCleanupRefresh, setPendingCleanupRefresh] = useState(0);
  const [orphanCleanupOpen, setOrphanCleanupOpen] = useState(false);
  const [encryptionSd, setEncryptionSd] = useState<StorageDirectory | null>(null);
  const [renameDialog, setRenameDialog] = useState<{
    open: boolean;
    sd: StorageDirectory | null;
    newName: string;
  }>({
    open: false,
    sd: null,
    newName: '',
  });

  // Snackbar state for rename errors
  const [snackbar, setSnackbar] = useState<{
    open: boolean;
    message: string;
  }>({
    open: false,
    message: '',
  });

  // Debounce timer for existing SD detection
  const sdCheckTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Only the most recent detection may report; a slow answer for an older location is dropped
  const detectSeq = useRef(0);
  const detectEncrypted = async (path: string | null) => {
    const seq = ++detectSeq.current;
    if (!path) {
      setExistingEnc(null);
      return;
    }
    const info = await window.electronAPI.sd.inspectPath(path);
    if (seq !== detectSeq.current) return;
    setExistingEnc(info.isSd && info.encrypted ? { path, keysPresent: info.keysPresent } : null);
  };

  // Debounced check: when name or path changes, detect existing SD
  useEffect(() => {
    if (!addDialogOpen || !newSdPath.trim()) return;

    if (sdCheckTimer.current) {
      clearTimeout(sdCheckTimer.current);
    }

    const name = newSdName.trim();

    sdCheckTimer.current = setTimeout(() => {
      void (async () => {
        const path = newSdPath.trim();
        if (!path) return;

        // Check if the selected path itself is an existing SD
        const directIsExisting = await window.electronAPI.sd.checkExistingSd(path);
        if (directIsExisting) {
          setNewSdIsExisting(true);
          await detectEncrypted(path);
          return;
        }

        // Check if the combined path (parent + name) is an existing SD
        if (name) {
          const combined = `${path}/${name}`;
          const combinedIsExisting = await window.electronAPI.sd.checkExistingSd(combined);
          setNewSdIsExisting(combinedIsExisting);
          await (combinedIsExisting ? detectEncrypted(combined) : detectEncrypted(null));
        } else {
          setNewSdIsExisting(false);
          await detectEncrypted(null);
        }
      })();
    }, 300);

    return () => {
      if (sdCheckTimer.current) {
        clearTimeout(sdCheckTimer.current);
      }
    };
  }, [newSdName, newSdPath, addDialogOpen]);

  // The encrypted copy of a storage space that went missing (GH #42): open the add dialog on it
  useEffect(() => {
    if (!attachSuggestion) return;
    setNewSdName(attachSuggestion.name);
    setNewSdPath(attachSuggestion.path);
    setAddDialogOpen(true);
  }, [attachSuggestion]);

  // Load SDs on mount
  useEffect(() => {
    void loadSds();
    void loadCloudPaths();
  }, []);

  const loadCloudPaths = async () => {
    try {
      const paths = await window.electronAPI.sd.getCloudStoragePaths();
      setCloudPaths(paths);
    } catch (err) {
      console.error('Failed to load cloud storage paths:', err);
    }
  };

  const loadSds = async () => {
    try {
      setLoading(true);
      setError(null);
      const sdList = await window.electronAPI.sd.list();
      setSds(sdList);
    } catch (err) {
      console.error('Failed to load SDs:', err);
      setError('Failed to load Storage Directories');
    } finally {
      setLoading(false);
    }
  };

  const closeAddDialog = () => {
    setAddDialogOpen(false);
    setNewSdName('');
    setNewSdPath('');
    setNewSdIsExisting(false);
    setExistingEnc(null);
    setAttachInput(emptyAttachInput());
    setEncryptNew(false);
    setNewSdEnc(emptyEncryptionInput());
    setNewSdRecoveryKey(null);
    setNewSdKeySaved(false);
  };

  const handleAttachEncrypted = async (path: string) => {
    if (!existingEnc?.keysPresent) {
      setError('The encryption keys are still syncing to this folder. Try again in a moment.');
      return;
    }
    if (!isAttachInputValid(attachInput)) {
      setError(
        attachInput.mode === 'password' && !attachInput.localPassword
          ? 'Enter a local password'
          : `Enter the ${attachInput.useRecoveryKey ? 'recovery key' : 'passphrase'}`
      );
      return;
    }
    try {
      setError(null);
      const result = await window.electronAPI.sd.attachEncrypted({
        name: newSdName.trim(),
        path,
        ...toAttachOptions(attachInput),
      });
      if (result.status === 'attached') {
        await loadSds();
        closeAddDialog();
      } else if (result.status === 'wrong-secret') {
        setError(`Wrong ${attachInput.useRecoveryKey ? 'recovery key' : 'passphrase'}`);
      } else if (result.status === 'not-synced') {
        setError('The encryption keys are still syncing to this folder. Try again in a moment.');
      } else {
        setError('Enter a local password');
      }
    } catch (err: unknown) {
      console.error('Failed to attach encrypted SD:', err);
      setError(err instanceof Error ? err.message : 'Failed to add Storage Space');
    }
  };

  const handleAddSd = async () => {
    if (!newSdName.trim() || !newSdPath.trim()) {
      setError('Name and location are required');
      return;
    }
    if (existingEnc) {
      await handleAttachEncrypted(existingEnc.path);
      return;
    }
    if (encryptNew && !isEncryptionInputValid(newSdEnc)) {
      setError('Enter a passphrase of at least 8 characters and confirm it');
      return;
    }

    try {
      setError(null);
      if (encryptNew) {
        const created = await window.electronAPI.sd.createEncrypted({
          name: newSdName.trim(),
          parentPath: newSdPath.trim(),
          ...toEncryptionOptions(newSdEnc),
        });
        await loadSds();
        setNewSdRecoveryKey(created.recoveryKey);
        return;
      }
      await window.electronAPI.sd.createNew(newSdName.trim(), newSdPath.trim());
      await loadSds();
      closeAddDialog();
    } catch (err: unknown) {
      console.error('Failed to create SD:', err);
      if (encryptNew && err instanceof Error) {
        setError(err.message);
        return;
      }
      if (err instanceof Error && err.message === 'This Storage Space is already added') {
        setError('This Storage Space is already added to NoteCove.');
      } else if (err instanceof Error && err.message.includes('already exists')) {
        setError(err.message);
      } else if (err instanceof Error && err.message.includes('UNIQUE constraint')) {
        setError('A Storage Space with this name or path already exists');
      } else {
        setError('Failed to create Storage Space');
      }
    }
  };

  const handleRemoveClick = (sd: StorageDirectory) => {
    setSdToRemove(sd);
    setRemoveDialogOpen(true);
  };

  const handleRemoveConfirm = async () => {
    if (!sdToRemove) return;

    try {
      setError(null);
      await window.electronAPI.sd.delete(sdToRemove.id);
      await loadSds();
      setRemoveDialogOpen(false);
      setSdToRemove(null);
    } catch (err) {
      console.error('Failed to delete SD:', err);
      setError('Failed to remove Storage Directory');
    }
  };

  const handleSetActive = async (sdId: string) => {
    try {
      setError(null);
      await window.electronAPI.sd.setActive(sdId);
      await loadSds();
    } catch (err) {
      console.error('Failed to set active SD:', err);
      setError('Failed to set active Storage Directory');
    }
  };

  const handleBrowsePath = async () => {
    // Cancel any pending debounce — Browse result takes precedence
    if (sdCheckTimer.current) {
      clearTimeout(sdCheckTimer.current);
    }

    try {
      // Start at the current path if one is already entered
      const selectedPath = await window.electronAPI.sd.selectPath(newSdPath.trim() || undefined);
      if (selectedPath) {
        setNewSdPath(selectedPath);
        setError(null);

        // Check whether the selected folder is itself an existing SD
        const isExisting = await window.electronAPI.sd.checkExistingSd(selectedPath);
        setNewSdIsExisting(isExisting);

        // Auto-fill name with folder basename when existing SD detected and name is blank
        if (isExisting && !newSdName.trim()) {
          const baseName = selectedPath.split('/').filter(Boolean).pop() ?? '';
          setNewSdName(baseName);
        }
      }
    } catch (err) {
      console.error('Failed to select path:', err);
      setError('Failed to open file picker');
    }
  };

  const handleCloudStorageQuickAdd = (name: string, basePath: string) => {
    setNewSdName(name);
    // Pre-fill the parent location with the cloud storage root
    setNewSdPath(basePath);
    setAddDialogOpen(true);
  };

  // Context menu handlers
  const handleContextMenu = (event: React.MouseEvent<HTMLElement>, sd: StorageDirectory) => {
    event.preventDefault();
    setContextMenu({
      anchorEl: event.currentTarget,
      sd,
    });
  };

  const handleCloseContextMenu = () => {
    setContextMenu(null);
  };

  // Rename handlers
  const handleRenameClick = () => {
    if (!contextMenu) return;
    setRenameDialog({
      open: true,
      sd: contextMenu.sd,
      newName: contextMenu.sd.name,
    });
    handleCloseContextMenu();
  };

  const handleRenameConfirm = async () => {
    if (!renameDialog.sd) return;

    const trimmedName = renameDialog.newName.trim();

    // Skip if name hasn't changed
    if (trimmedName === renameDialog.sd.name) {
      handleRenameCancel();
      return;
    }

    try {
      await window.electronAPI.sd.rename(renameDialog.sd.id, trimmedName);
      await loadSds();
      handleRenameCancel();
    } catch (err) {
      console.error('Failed to rename SD:', err);
      // Show error in snackbar
      const message = err instanceof Error ? err.message : 'Failed to rename Storage Directory';
      setSnackbar({ open: true, message });
      handleRenameCancel();
    }
  };

  const handleRenameCancel = () => {
    setRenameDialog({
      open: false,
      sd: null,
      newName: '',
    });
  };

  const handleSnackbarClose = () => {
    setSnackbar({ open: false, message: '' });
  };

  if (loading) {
    return (
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: 200,
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box>
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          mb: 2,
        }}
      >
        <Typography variant="h6" component="h3">
          Storage Spaces
        </Typography>
        <Button
          variant="contained"
          startIcon={<AddIcon />}
          onClick={() => {
            setAddDialogOpen(true);
          }}
        >
          Add Space
        </Button>
      </Box>

      {error && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          onClose={() => {
            setError(null);
          }}
        >
          {error}
        </Alert>
      )}

      <PendingCleanupList key={pendingCleanupRefresh} />

      <Box sx={{ mb: 2 }}>
        <Button
          size="small"
          onClick={() => {
            setOrphanCleanupOpen(true);
          }}
        >
          Clean up an old unencrypted storage directory…
        </Button>
      </Box>

      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
          mb: 2,
        }}
      >
        Storage Spaces are dedicated folders on disk where your notes live. Place them in a cloud
        folder (iCloud Drive, Dropbox, Google Drive) and they&apos;ll sync across all your devices
        automatically.
      </Typography>

      {/* Cloud Storage Quick Add - hidden in paranoid mode */}
      {Object.keys(cloudPaths).length > 0 && profileMode !== 'paranoid' && (
        <Box
          sx={{
            mb: 3,
          }}
        >
          <Typography
            variant="subtitle2"
            sx={{
              color: 'text.secondary',
              mb: 1,
            }}
          >
            Quick Add from Cloud Storage:
          </Typography>
          <ButtonGroup variant="outlined" size="small">
            {cloudPaths['iCloudDrive'] && (
              <Button
                startIcon={<CloudIcon />}
                onClick={() => {
                  const path = cloudPaths['iCloudDrive'];
                  if (path) handleCloudStorageQuickAdd('iCloud Drive', path);
                }}
              >
                iCloud Drive
              </Button>
            )}
            {cloudPaths['Dropbox'] && (
              <Button
                startIcon={<CloudIcon />}
                onClick={() => {
                  const path = cloudPaths['Dropbox'];
                  if (path) handleCloudStorageQuickAdd('Dropbox', path);
                }}
              >
                Dropbox
              </Button>
            )}
            {cloudPaths['GoogleDrive'] && (
              <Button
                startIcon={<CloudIcon />}
                onClick={() => {
                  const path = cloudPaths['GoogleDrive'];
                  if (path) handleCloudStorageQuickAdd('Google Drive', path);
                }}
              >
                Google Drive
              </Button>
            )}
            {cloudPaths['OneDrive'] && (
              <Button
                startIcon={<CloudIcon />}
                onClick={() => {
                  const path = cloudPaths['OneDrive'];
                  if (path) handleCloudStorageQuickAdd('OneDrive', path);
                }}
              >
                OneDrive
              </Button>
            )}
          </ButtonGroup>
        </Box>
      )}

      {sds.length === 0 ? (
        <Alert severity="info">No Storage Directories configured. Add one to get started.</Alert>
      ) : (
        <List>
          {sds.map((sd) => (
            <ListItem
              key={sd.id}
              sx={{
                border: 1,
                borderColor: 'divider',
                borderRadius: 1,
                mb: 1,
                cursor: 'context-menu',
              }}
              onContextMenu={(e) => {
                handleContextMenu(e, sd);
              }}
            >
              <FolderIcon sx={{ mr: 2, color: 'primary.main' }} />
              <ListItemText
                primary={
                  <Box
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1,
                    }}
                  >
                    <Typography variant="subtitle1">{sd.name}</Typography>
                    {sd.encrypted && (
                      <Chip icon={<LockIcon />} label="Encrypted" size="small" variant="outlined" />
                    )}
                    {sd.isActive && (
                      <Chip
                        icon={<CheckCircleIcon />}
                        label="Active"
                        size="small"
                        color="primary"
                      />
                    )}
                  </Box>
                }
                secondary={sd.path}
              />
              <ListItemSecondaryAction>
                <Box
                  sx={{
                    display: 'flex',
                    gap: 1,
                  }}
                >
                  {!sd.isActive && (
                    <Button size="small" onClick={() => void handleSetActive(sd.id)}>
                      Set Active
                    </Button>
                  )}
                  <IconButton
                    edge="end"
                    aria-label="delete"
                    onClick={() => {
                      handleRemoveClick(sd);
                    }}
                    disabled={sds.length === 1} // Cannot remove last SD
                  >
                    <DeleteIcon />
                  </IconButton>
                </Box>
              </ListItemSecondaryAction>
            </ListItem>
          ))}
        </List>
      )}

      {/* Add SD Dialog */}
      <Dialog
        open={addDialogOpen}
        onClose={() => {
          if (newSdRecoveryKey) return;
          setAddDialogOpen(false);
          setNewSdIsExisting(false);
        }}
        maxWidth="sm"
        fullWidth
        aria-labelledby="add-sd-dialog-title"
      >
        <DialogTitle id="add-sd-dialog-title">Add Storage Space</DialogTitle>
        {newSdRecoveryKey ? (
          <>
            <DialogContent>
              <RecoveryKeyPanel
                recoveryKey={newSdRecoveryKey}
                saved={newSdKeySaved}
                onSavedChange={setNewSdKeySaved}
              />
            </DialogContent>
            <DialogActions>
              <Button variant="contained" disabled={!newSdKeySaved} onClick={closeAddDialog}>
                Done
              </Button>
            </DialogActions>
          </>
        ) : (
          <>
            <DialogContent>
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                  mb: 2,
                }}
              >
                A Storage Space keeps your notes in a dedicated folder. Choose where to put it and
                give it a name — we&apos;ll create the folder for you.
              </Typography>
              <TextField
                // Opened by a user action; moving focus to the field is the expected behavior
                // eslint-disable-next-line jsx-a11y/no-autofocus -- dialog opened by a user action
                autoFocus
                margin="dense"
                label="Name"
                fullWidth
                variant="outlined"
                value={newSdName}
                onChange={(e) => {
                  setNewSdName(e.target.value);
                }}
                placeholder="e.g., Work, Personal"
                sx={{ mb: 2 }}
              />
              <Box
                sx={{
                  display: 'flex',
                  gap: 1,
                }}
              >
                <TextField
                  margin="dense"
                  label="Location"
                  fullWidth
                  variant="outlined"
                  value={newSdPath}
                  onChange={(e) => {
                    setNewSdPath(e.target.value);
                  }}
                  placeholder="Choose where to create the folder"
                />
                <Button
                  variant="outlined"
                  onClick={() => {
                    void handleBrowsePath();
                  }}
                  sx={{ mt: 1, mb: 1, flexShrink: 0 }}
                >
                  Browse...
                </Button>
              </Box>
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                  mt: 1,
                  display: 'block',
                }}
              >
                {newSdIsExisting
                  ? 'This folder is already a NoteCove Storage Space. It will be added with the name you provide.'
                  : `A new folder named "${newSdName.trim() || '…'}" will be created inside the chosen location.`}
              </Typography>
              {existingEnc && (
                <>
                  <Typography variant="body2" sx={{ mt: 1 }}>
                    {existingEnc.keysPresent
                      ? 'This Storage Space is encrypted. Enter its passphrase to add it.'
                      : 'This Storage Space is encrypted, but its keys are still syncing to this folder. Try again in a moment.'}
                  </Typography>
                  {existingEnc.keysPresent && (
                    <AttachEncryptedFields value={attachInput} onChange={setAttachInput} />
                  )}
                </>
              )}
              {!newSdIsExisting && (
                <Box sx={{ mt: 1, display: 'flex', alignItems: 'center' }}>
                  <FormControlLabel
                    sx={{ mr: 0 }}
                    control={
                      <Checkbox
                        checked={encryptNew}
                        onChange={(e) => {
                          setEncryptNew(e.target.checked);
                        }}
                      />
                    }
                    label="Encrypt this storage space"
                  />
                  <BetaChip />
                </Box>
              )}
              {encryptNew && !newSdIsExisting && (
                <EncryptionFields value={newSdEnc} onChange={setNewSdEnc} />
              )}
            </DialogContent>
            <DialogActions>
              <Button onClick={closeAddDialog}>Cancel</Button>
              <Button
                onClick={() => void handleAddSd()}
                variant="contained"
                disabled={encryptNew && !newSdIsExisting && !isBetaAcknowledged(newSdEnc)}
              >
                Add
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>

      {/* Remove SD Confirmation Dialog */}
      <Dialog
        open={removeDialogOpen}
        onClose={() => {
          setRemoveDialogOpen(false);
        }}
        aria-labelledby="remove-sd-dialog-title"
      >
        <DialogTitle id="remove-sd-dialog-title">Remove Storage Directory?</DialogTitle>
        <DialogContent>
          <Typography>Are you sure you want to remove &quot;{sdToRemove?.name}&quot;?</Typography>
          <Alert severity="warning" sx={{ mt: 2 }}>
            This will not delete the files on disk, only remove it from NoteCove.
          </Alert>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setRemoveDialogOpen(false);
            }}
          >
            Cancel
          </Button>
          <Button onClick={() => void handleRemoveConfirm()} color="error" variant="contained">
            Remove
          </Button>
        </DialogActions>
      </Dialog>

      {/* Context Menu for SD items */}
      <Menu
        open={contextMenu !== null}
        onClose={handleCloseContextMenu}
        anchorEl={contextMenu?.anchorEl}
      >
        <MenuItem onClick={handleRenameClick}>
          <EditIcon fontSize="small" sx={{ mr: 1 }} />
          Rename
        </MenuItem>
        <MenuItem
          onClick={() => {
            setConvertSd(contextMenu?.sd ?? null);
            handleCloseContextMenu();
          }}
        >
          {contextMenu?.sd.encrypted ? (
            <LockOpenIcon fontSize="small" sx={{ mr: 1 }} />
          ) : (
            <LockIcon fontSize="small" sx={{ mr: 1 }} />
          )}
          {contextMenu?.sd.encrypted ? 'Decrypt…' : 'Encrypt…'}
          <BetaChip />
        </MenuItem>
        {contextMenu?.sd.encrypted && (
          <MenuItem
            onClick={() => {
              setEncryptionSd(contextMenu.sd);
              handleCloseContextMenu();
            }}
          >
            <SettingsIcon fontSize="small" sx={{ mr: 1 }} />
            Encryption settings…
          </MenuItem>
        )}
      </Menu>

      {encryptionSd && (
        <SdEncryptionDialog
          open
          sd={encryptionSd}
          onClose={() => {
            setEncryptionSd(null);
          }}
        />
      )}

      {convertSd && (
        <ConvertStorageDialog
          open
          sd={convertSd}
          onClose={() => {
            setConvertSd(null);
          }}
          onConverted={() => {
            void loadSds();
            setPendingCleanupRefresh((n) => n + 1);
          }}
        />
      )}

      <OrphanSdCleanupDialog
        open={orphanCleanupOpen}
        onClose={() => {
          setOrphanCleanupOpen(false);
        }}
      />

      {/* Rename SD Dialog */}
      <Dialog
        open={renameDialog.open}
        onClose={handleRenameCancel}
        maxWidth="xs"
        fullWidth
        aria-labelledby="rename-sd-dialog-title"
      >
        <DialogTitle id="rename-sd-dialog-title">Rename Storage Directory</DialogTitle>
        <DialogContent>
          <TextField
            // Opened by a user action; moving focus to the field is the expected behavior
            // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
            autoFocus
            margin="dense"
            label="Name"
            type="text"
            fullWidth
            value={renameDialog.newName}
            onChange={(e) => {
              setRenameDialog({ ...renameDialog, newName: e.target.value });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && renameDialog.newName.trim()) {
                void handleRenameConfirm();
              } else if (e.key === 'Escape') {
                handleRenameCancel();
              }
            }}
            onFocus={(e) => {
              // Select all text when focused
              e.target.select();
            }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={handleRenameCancel}>Cancel</Button>
          <Button
            onClick={() => {
              void handleRenameConfirm();
            }}
            variant="contained"
            disabled={!renameDialog.newName.trim()}
          >
            OK
          </Button>
        </DialogActions>
      </Dialog>

      {/* Error Snackbar for rename failures */}
      <Snackbar
        open={snackbar.open}
        autoHideDuration={5000}
        onClose={handleSnackbarClose}
        message={snackbar.message}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />
    </Box>
  );
};

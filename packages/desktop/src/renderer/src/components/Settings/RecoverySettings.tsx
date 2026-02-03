/**
 * Recovery Settings Component
 *
 * Displays backups and provides recovery tools
 */

import React, { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  Button,
  Alert,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  CircularProgress,
  TextField,
  FormControlLabel,
  Checkbox,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  IconButton,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import RestoreIcon from '@mui/icons-material/Restore';
import BackupIcon from '@mui/icons-material/Backup';
import FolderIcon from '@mui/icons-material/Folder';

interface Backup {
  backupId: string;
  sdUuid: string;
  sdName: string;
  timestamp: number;
  noteCount: number;
  folderCount: number;
  sizeBytes: number;
  isPacked: boolean;
  description?: string;
  backupPath: string;
}

interface StorageDir {
  id: string;
  name: string;
  path: string;
}

export const RecoverySettings: React.FC = () => {
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  // Backups state
  const [backups, setBackups] = useState<Backup[]>([]);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [storageDirs, setStorageDirs] = useState<StorageDir[]>([]);
  const [createBackupDialog, setCreateBackupDialog] = useState(false);
  const [selectedSd, setSelectedSd] = useState<string>('');
  const [backupDescription, setBackupDescription] = useState('');
  const [packAndSnapshot, setPackAndSnapshot] = useState(false);
  const [customBackupPath, setCustomBackupPath] = useState<string>('');
  const [restoreDialog, setRestoreDialog] = useState<{
    open: boolean;
    backup: Backup | null;
  }>({ open: false, backup: null });
  const [restorePath, setRestorePath] = useState('');
  const [registerAsNew, setRegisterAsNew] = useState(true);
  const [customRestoreDialog, setCustomRestoreDialog] = useState(false);
  const [customBackupLocation, setCustomBackupLocation] = useState('');
  const [customRestoreTarget, setCustomRestoreTarget] = useState('');
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const loadBackups = async () => {
    try {
      setBackupsLoading(true);
      setError(null);
      const allBackups = await window.electronAPI.backup.listBackups();
      setBackups(allBackups);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load backups');
    } finally {
      setBackupsLoading(false);
    }
  };

  const loadStorageDirs = async () => {
    try {
      const sds = await window.electronAPI.sd.list();
      setStorageDirs(sds);
      if (sds.length > 0 && !selectedSd && sds[0]) {
        setSelectedSd(sds[0].id);
      }
    } catch (err) {
      console.error('Failed to load storage directories:', err);
    }
  };

  useEffect(() => {
    void loadBackups();
    void loadStorageDirs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const formatDate = (timestamp: number): string => {
    return new Date(timestamp).toLocaleString();
  };

  const formatSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleSelectBackupPath = async () => {
    try {
      const path = await window.electronAPI.sd.selectPath();
      if (path) {
        setCustomBackupPath(path);
      }
    } catch (err) {
      console.error('Failed to select backup path:', err);
    }
  };

  const handleCreateBackup = async () => {
    if (!selectedSd) return;

    setProcessing(true);
    try {
      await window.electronAPI.backup.createManualBackup(
        selectedSd,
        packAndSnapshot,
        backupDescription || undefined,
        customBackupPath || undefined
      );
      await loadBackups();
      setCreateBackupDialog(false);
      setBackupDescription('');
      setPackAndSnapshot(false);
      setCustomBackupPath('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create backup');
    } finally {
      setProcessing(false);
    }
  };

  const handleRestoreBackup = async () => {
    if (!restoreDialog.backup || !restorePath) return;

    setProcessing(true);
    setRestoreError(null); // Clear any previous errors
    try {
      await window.electronAPI.backup.restoreFromBackup(
        restoreDialog.backup.backupId,
        restorePath,
        registerAsNew
      );
      await loadStorageDirs();
      setRestoreDialog({ open: false, backup: null });
      setRestorePath('');
      setRegisterAsNew(true);
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Failed to restore backup');
    } finally {
      setProcessing(false);
    }
  };

  const handleDeleteBackup = async (backupId: string) => {
    if (!confirm('Are you sure you want to delete this backup?')) return;

    setProcessing(true);
    try {
      await window.electronAPI.backup.deleteBackup(backupId);
      await loadBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete backup');
    } finally {
      setProcessing(false);
    }
  };

  const handleSelectPath = async () => {
    try {
      const path = await window.electronAPI.sd.selectPath();
      if (path) {
        setRestorePath(path);
      }
    } catch (err) {
      console.error('Failed to select path:', err);
    }
  };

  const handleSelectCustomBackupLocation = async () => {
    try {
      const path = await window.electronAPI.sd.selectPath();
      if (path) {
        setCustomBackupLocation(path);
      }
    } catch (err) {
      console.error('Failed to select backup location:', err);
    }
  };

  const handleSelectCustomRestoreTarget = async () => {
    try {
      const path = await window.electronAPI.sd.selectPath();
      if (path) {
        setCustomRestoreTarget(path);
      }
    } catch (err) {
      console.error('Failed to select restore target:', err);
    }
  };

  const handleRestoreFromCustomLocation = async () => {
    if (!customBackupLocation || !customRestoreTarget) return;

    setProcessing(true);
    setRestoreError(null); // Clear any previous errors
    try {
      // Call restore with the full backup path
      await window.electronAPI.backup.restoreFromCustomPath(
        customBackupLocation,
        customRestoreTarget,
        registerAsNew
      );
      await loadStorageDirs();
      setCustomRestoreDialog(false);
      setCustomBackupLocation('');
      setCustomRestoreTarget('');
      setRegisterAsNew(true);
    } catch (err) {
      setRestoreError(
        err instanceof Error ? err.message : 'Failed to restore from custom location'
      );
    } finally {
      setProcessing(false);
    }
  };

  return (
    <Box>
      <Typography variant="h6" gutterBottom>
        Backups & Recovery
      </Typography>

      {error && (
        <Alert
          severity="error"
          onClose={() => {
            setError(null);
          }}
          sx={{ mb: 2 }}
        >
          {error}
        </Alert>
      )}

      <Typography variant="body2" color="text.secondary" paragraph>
        Create and manage backups of your Storage Directories. Backups include all notes, folders,
        and settings.
      </Typography>

      <Box display="flex" justifyContent="space-between" alignItems="center" mb={2}>
        <Typography variant="subtitle2">Available Backups ({backups.length})</Typography>
        <Box display="flex" gap={1}>
          <Button
            variant="outlined"
            startIcon={<FolderIcon />}
            onClick={() => {
              setCustomRestoreDialog(true);
            }}
          >
            Restore from Custom Location
          </Button>
          <Button
            variant="contained"
            startIcon={<BackupIcon />}
            onClick={() => {
              setCreateBackupDialog(true);
            }}
            disabled={storageDirs.length === 0}
          >
            Create Backup
          </Button>
        </Box>
      </Box>

      {backupsLoading ? (
        <Box display="flex" justifyContent="center" p={4}>
          <CircularProgress />
        </Box>
      ) : backups.length === 0 ? (
        <Alert severity="info">
          No backups found. Create your first backup to protect your data.
        </Alert>
      ) : (
        <TableContainer component={Paper} variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Storage Directory</TableCell>
                <TableCell>Date</TableCell>
                <TableCell align="right">Notes</TableCell>
                <TableCell align="right">Size</TableCell>
                <TableCell>Description</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {backups.map((backup) => (
                <TableRow key={backup.backupId}>
                  <TableCell>{backup.sdName}</TableCell>
                  <TableCell>{formatDate(backup.timestamp)}</TableCell>
                  <TableCell align="right">{backup.noteCount}</TableCell>
                  <TableCell align="right">{formatSize(backup.sizeBytes)}</TableCell>
                  <TableCell>
                    {backup.description ?? <em>No description</em>}
                    {backup.isPacked && <Chip label="Packed" size="small" sx={{ ml: 1 }} />}
                  </TableCell>
                  <TableCell align="right">
                    <IconButton
                      size="small"
                      onClick={() => {
                        setRestoreDialog({ open: true, backup });
                      }}
                      title="Restore"
                    >
                      <RestoreIcon fontSize="small" />
                    </IconButton>
                    <IconButton
                      size="small"
                      onClick={() => {
                        void handleDeleteBackup(backup.backupId);
                      }}
                      title="Delete"
                      disabled={processing}
                    >
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Box display="flex" justifyContent="flex-end" mt={2}>
        <Button
          variant="outlined"
          onClick={() => {
            void loadBackups();
          }}
          disabled={backupsLoading}
        >
          Refresh
        </Button>
      </Box>

      {/* Create Backup Dialog */}
      <Dialog
        open={createBackupDialog}
        onClose={() => {
          if (!processing) {
            setCreateBackupDialog(false);
          }
        }}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Create Backup</DialogTitle>
        <DialogContent>
          <Box sx={{ pt: 1 }}>
            <TextField
              select
              fullWidth
              label="Storage Directory"
              value={selectedSd}
              onChange={(e) => {
                setSelectedSd(e.target.value);
              }}
              SelectProps={{ native: true }}
              sx={{ mb: 2 }}
            >
              {storageDirs.map((sd) => (
                <option key={sd.id} value={sd.id}>
                  {sd.name} ({sd.path})
                </option>
              ))}
            </TextField>

            <TextField
              fullWidth
              label="Description (optional)"
              value={backupDescription}
              onChange={(e) => {
                setBackupDescription(e.target.value);
              }}
              placeholder="e.g., Before major update"
              sx={{ mb: 2 }}
            />

            <FormControlLabel
              control={
                <Checkbox
                  checked={packAndSnapshot}
                  onChange={(e) => {
                    setPackAndSnapshot(e.target.checked);
                  }}
                />
              }
              label="Pack and snapshot (optimizes size, takes longer)"
            />

            <Box sx={{ mt: 2, mb: 2 }}>
              <Typography variant="body2" gutterBottom>
                Backup Location (optional)
              </Typography>
              <Box display="flex" gap={1} alignItems="center">
                <TextField
                  fullWidth
                  size="small"
                  value={customBackupPath}
                  placeholder="Default: User Data/.backups"
                  disabled
                  variant="outlined"
                />
                <Button
                  variant="outlined"
                  onClick={() => {
                    void handleSelectBackupPath();
                  }}
                  size="small"
                  disabled={processing}
                >
                  Choose
                </Button>
                {customBackupPath && (
                  <Button
                    variant="outlined"
                    onClick={() => {
                      setCustomBackupPath('');
                    }}
                    size="small"
                    disabled={processing}
                    color="secondary"
                  >
                    Clear
                  </Button>
                )}
              </Box>
            </Box>

            <Alert severity="info">
              This will create a complete backup of the selected Storage Directory including all
              notes, folders, and settings.
            </Alert>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setCreateBackupDialog(false);
            }}
            disabled={processing}
          >
            Cancel
          </Button>
          <Button
            onClick={() => {
              void handleCreateBackup();
            }}
            variant="contained"
            disabled={processing || !selectedSd}
          >
            {processing ? <CircularProgress size={20} /> : 'Create Backup'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Restore Backup Dialog */}
      <Dialog
        open={restoreDialog.open}
        onClose={() => {
          if (!processing) {
            setRestoreDialog({ open: false, backup: null });
            setRestorePath('');
            setRestoreError(null);
          }
        }}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Restore Backup</DialogTitle>
        <DialogContent>
          {restoreError && (
            <Alert
              severity="error"
              onClose={() => {
                setRestoreError(null);
              }}
              sx={{ mb: 2, mt: 1 }}
            >
              {restoreError}
            </Alert>
          )}
          {restoreDialog.backup && (
            <Box sx={{ pt: 1 }}>
              <Typography variant="body2" gutterBottom>
                <strong>Storage Directory:</strong> {restoreDialog.backup.sdName}
              </Typography>
              <Typography variant="body2" gutterBottom>
                <strong>Date:</strong> {formatDate(restoreDialog.backup.timestamp)}
              </Typography>
              <Typography variant="body2" gutterBottom>
                <strong>Notes:</strong> {restoreDialog.backup.noteCount}
              </Typography>

              <TextField
                fullWidth
                label="Restore Location"
                value={restorePath}
                onChange={(e) => {
                  setRestorePath(e.target.value);
                }}
                placeholder="/path/to/restore/location"
                sx={{ mt: 2, mb: 2 }}
                InputProps={{
                  endAdornment: (
                    <IconButton onClick={() => void handleSelectPath()}>
                      <FolderIcon />
                    </IconButton>
                  ),
                }}
              />

              <FormControlLabel
                control={
                  <Checkbox
                    checked={registerAsNew}
                    onChange={(e) => {
                      setRegisterAsNew(e.target.checked);
                    }}
                  />
                }
                label='Register as new Storage Directory (name will be "[Original Name] (Restored)")'
              />

              <Alert severity="info" sx={{ mt: 2 }}>
                This will extract the backup to the specified location. If &quot;Register as
                new&quot; is checked, it will be added with a different name to avoid conflicts with
                existing storage directories.
              </Alert>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setRestoreDialog({ open: false, backup: null });
              setRestorePath('');
              setRestoreError(null);
            }}
            disabled={processing}
          >
            Cancel
          </Button>
          <Button
            onClick={() => {
              void handleRestoreBackup();
            }}
            variant="contained"
            disabled={processing || !restorePath}
          >
            {processing ? <CircularProgress size={20} /> : 'Restore'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Restore from Custom Location Dialog */}
      <Dialog
        open={customRestoreDialog}
        onClose={() => {
          if (!processing) {
            setCustomRestoreDialog(false);
            setCustomBackupLocation('');
            setCustomRestoreTarget('');
            setRestoreError(null);
          }
        }}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Restore from Custom Location</DialogTitle>
        <DialogContent>
          {restoreError && (
            <Alert
              severity="error"
              onClose={() => {
                setRestoreError(null);
              }}
              sx={{ mb: 2, mt: 1 }}
            >
              {restoreError}
            </Alert>
          )}
          <Box sx={{ pt: 1 }}>
            <Typography variant="body2" color="text.secondary" paragraph>
              Select a backup directory that was saved to a custom location and specify where to
              restore it.
            </Typography>

            <Box sx={{ mb: 2 }}>
              <Typography variant="body2" gutterBottom>
                <strong>Backup Location:</strong>
              </Typography>
              <Box display="flex" gap={1} alignItems="center">
                <TextField
                  fullWidth
                  value={customBackupLocation}
                  onChange={(e) => {
                    setCustomBackupLocation(e.target.value);
                  }}
                  placeholder="/path/to/backup-directory"
                  size="small"
                />
                <Button
                  variant="outlined"
                  onClick={() => {
                    void handleSelectCustomBackupLocation();
                  }}
                  startIcon={<FolderIcon />}
                >
                  Choose
                </Button>
              </Box>
            </Box>

            <Box sx={{ mb: 2 }}>
              <Typography variant="body2" gutterBottom>
                <strong>Restore To:</strong>
              </Typography>
              <Box display="flex" gap={1} alignItems="center">
                <TextField
                  fullWidth
                  value={customRestoreTarget}
                  onChange={(e) => {
                    setCustomRestoreTarget(e.target.value);
                  }}
                  placeholder="/path/to/restore/location"
                  size="small"
                />
                <Button
                  variant="outlined"
                  onClick={() => {
                    void handleSelectCustomRestoreTarget();
                  }}
                  startIcon={<FolderIcon />}
                >
                  Choose
                </Button>
              </Box>
            </Box>

            <FormControlLabel
              control={
                <Checkbox
                  checked={registerAsNew}
                  onChange={(e) => {
                    setRegisterAsNew(e.target.checked);
                  }}
                />
              }
              label='Register as new Storage Directory (name will be "[Original Name] (Restored)")'
            />

            <Alert severity="info" sx={{ mt: 2 }}>
              The backup directory should be the folder containing database.db, notes/, and folders/
              subdirectories (e.g., backup-1234567890-abc123). &quot;Register as new&quot; is
              recommended to avoid conflicts with existing storage directories.
            </Alert>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setCustomRestoreDialog(false);
              setCustomBackupLocation('');
              setCustomRestoreTarget('');
              setRestoreError(null);
            }}
            disabled={processing}
          >
            Cancel
          </Button>
          <Button
            onClick={() => {
              void handleRestoreFromCustomLocation();
            }}
            variant="contained"
            disabled={processing || !customBackupLocation || !customRestoreTarget}
          >
            {processing ? <CircularProgress size={20} /> : 'Restore'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

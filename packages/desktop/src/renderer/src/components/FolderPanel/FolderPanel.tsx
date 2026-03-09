/**
 * Folder Panel Component
 *
 * Displays the folder tree navigation with selection and expansion state.
 * Phase 2.4.1: Basic display with persistent state.
 */

import React, { useCallback, useEffect, useState, useRef } from 'react';
import {
  Box,
  Typography,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Button,
} from '@mui/material';
import { Add as AddIcon, Settings as SettingsIcon } from '@mui/icons-material';
import { FolderTree } from './FolderTree';
import { ProjectsSection } from './ProjectsSection';
import { SmartFolderPanel } from '../SmartFolderPanel/SmartFolderPanel';
import { SmartFolderDialog } from '../SmartFolderDialog/SmartFolderDialog';

export interface FolderPanelProps {
  onOpenSettings?: () => void;
  activeSdId?: string;
  onActiveSdChange?: (sdId: string) => void;
  /** Controlled selected folder ID (lifted state for window isolation) */
  selectedFolderId: string | null;
  /** Callback when folder selection changes */
  onFolderSelect: (folderId: string | null) => void;
}

export const FolderPanel: React.FC<FolderPanelProps> = ({
  onOpenSettings,
  activeSdId,
  onActiveSdChange,
  selectedFolderId,
  onFolderSelect,
}) => {
  const [expandedFolderIds, setExpandedFolderIds] = useState<string[]>([]);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const folderNameInputRef = useRef<HTMLInputElement>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [stateLoaded, setStateLoaded] = useState(false);
  const [smartFolderDialog, setSmartFolderDialog] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    smartFolderId?: string;
  }>({ open: false, mode: 'create' });

  const loadState = useCallback(async (): Promise<void> => {
    try {
      // Load active SD
      const loadedActiveSdId = await window.electronAPI.sd.getActive();
      if (loadedActiveSdId && onActiveSdChange) {
        onActiveSdChange(loadedActiveSdId);
      }

      // Note: selectedFolderId is now controlled by parent (App.tsx) for window isolation

      // Load expanded folders
      const expandedState = await window.electronAPI.appState.get('expandedFolderIds');
      if (expandedState) {
        setExpandedFolderIds(JSON.parse(expandedState) as string[]);
      } else {
        // No saved state - in multi-SD mode, the tree will handle default expansion
        setExpandedFolderIds([]);
      }

      // Mark state as loaded
      setStateLoaded(true);
    } catch (err) {
      console.error('Failed to load folder state:', err);
      setStateLoaded(true); // Still mark as loaded even on error
    }
  }, [onActiveSdChange]);

  // Load persisted state on mount
  useEffect(() => {
    void loadState();
  }, [loadState]);

  // Listen for folder updates from other windows or file system changes
  useEffect(() => {
    const unsubscribe = window.electronAPI.folder.onUpdated((data) => {
      console.log('[FolderPanel] Received folder:updated event:', data);
      // Refresh the folder tree
      setRefreshTrigger((prev) => prev + 1);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Listen for SD updates (create, setActive)
  useEffect(() => {
    const unsubscribe = window.electronAPI.sd.onUpdated((data) => {
      console.log('[FolderPanel] Received sd:updated event:', data);
      // Refresh the folder tree to show new SD or active SD change
      setRefreshTrigger((prev) => prev + 1);

      // If SD was set active, update local state
      if (data.operation === 'setActive' && onActiveSdChange) {
        onActiveSdChange(data.sdId);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [onActiveSdChange]);

  // Focus the folder name input when the create dialog opens
  // Use setTimeout to wait for the dialog transition to complete
  useEffect(() => {
    if (!createDialogOpen) {
      return;
    }
    const timer = setTimeout(() => {
      folderNameInputRef.current?.focus();
    }, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [createDialogOpen]);

  const handleFolderSelect = useCallback(
    (folderId: string | null): void => {
      // Delegate to parent for window-isolated state management
      onFolderSelect(folderId);
    },
    [onFolderSelect]
  );

  const handleExpandedChange = useCallback((expandedIds: string[]): void => {
    setExpandedFolderIds(expandedIds);

    // Persist expansion state
    window.electronAPI.appState
      .set('expandedFolderIds', JSON.stringify(expandedIds))
      .catch((err) => {
        console.error('Failed to save expanded folders:', err);
      });
  }, []);

  const handleActiveSdChange = async (sdId: string): Promise<void> => {
    try {
      // Update parent state
      onActiveSdChange?.(sdId);

      // Set as active in backend
      await window.electronAPI.sd.setActive(sdId);

      // Persist in app state
      await window.electronAPI.appState.set('activeSdId', sdId);
    } catch (err) {
      console.error('Failed to change active SD:', err);
    }
  };

  const handleCreateClick = (): void => {
    setCreateDialogOpen(true);
    setNewFolderName('');
    setCreateError(null);
  };

  const handleCreateCancel = (): void => {
    setCreateDialogOpen(false);
    setNewFolderName('');
    setCreateError(null);
  };

  const handleCreateConfirm = async (): Promise<void> => {
    try {
      setCreateError(null);

      // Must have an active SD to create a folder
      if (!activeSdId) {
        setCreateError('No active storage directory');
        return;
      }

      // Determine parent folder
      let parentId: string | null = null;
      if (selectedFolderId) {
        // Handle multi-SD special nodes
        if (
          selectedFolderId.startsWith('all-notes:') ||
          selectedFolderId.startsWith('recently-deleted:') ||
          selectedFolderId.startsWith('sd:') ||
          selectedFolderId.startsWith('smart-folder:')
        ) {
          // Creating at root level of the SD
          parentId = null;
        } else {
          // Creating as a subfolder
          parentId = selectedFolderId;
        }
      }

      // Create folder via IPC
      const newFolderId = await window.electronAPI.folder.create(
        activeSdId,
        parentId,
        newFolderName
      );

      // Close dialog
      setCreateDialogOpen(false);
      setNewFolderName('');

      // Refresh folder tree
      setRefreshTrigger((prev) => prev + 1);

      // Expand parent folder if creating subfolder
      if (parentId && !expandedFolderIds.includes(parentId)) {
        const newExpanded = [...expandedFolderIds, parentId];
        setExpandedFolderIds(newExpanded);
        window.electronAPI.appState
          .set('expandedFolderIds', JSON.stringify(newExpanded))
          .catch((err) => {
            console.error('Failed to save expanded folders:', err);
          });
      }

      // Select the new folder (parent handles persistence)
      onFolderSelect(newFolderId);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create folder');
    }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Header */}
      <Box
        sx={{
          padding: 2,
          borderBottom: 1,
          borderColor: 'divider',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <Typography variant="h6">Folders</Typography>
        <Box display="flex" gap={0.5}>
          <IconButton size="small" onClick={handleCreateClick} title="Create folder">
            <AddIcon />
          </IconButton>
          {onOpenSettings && (
            <IconButton size="small" onClick={onOpenSettings} title="Settings">
              <SettingsIcon />
            </IconButton>
          )}
        </Box>
      </Box>

      {/* Folder Tree */}
      <Box sx={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ flex: 1, overflow: 'auto' }}>
          {stateLoaded ? (
            <FolderTree
              selectedFolderId={selectedFolderId}
              expandedFolderIds={expandedFolderIds}
              onFolderSelect={handleFolderSelect}
              onExpandedChange={handleExpandedChange}
              refreshTrigger={refreshTrigger}
              onRefresh={() => {
                setRefreshTrigger((prev) => prev + 1);
              }}
              {...(activeSdId && { activeSdId })}
              onActiveSdChange={(sdId) => {
                void handleActiveSdChange(sdId);
              }}
            />
          ) : (
            <Box sx={{ p: 2, textAlign: 'center' }}>
              <Typography variant="body2" color="text.secondary">
                Loading folders...
              </Typography>
            </Box>
          )}
        </Box>

        {/* Projects Section */}
        <ProjectsSection />

        {/* Smart Folders Section */}
        <SmartFolderPanel
          activeSdId={activeSdId}
          selectedFolderId={selectedFolderId}
          onFolderSelect={onFolderSelect}
          onCreateClick={() => setSmartFolderDialog({ open: true, mode: 'create' })}
          onEditClick={(smartFolderId) =>
            setSmartFolderDialog({ open: true, mode: 'edit', smartFolderId })
          }
        />
      </Box>

      {/* Create Folder Dialog */}
      <Dialog open={createDialogOpen} onClose={handleCreateCancel} maxWidth="xs" fullWidth>
        <DialogTitle>Create New Folder</DialogTitle>
        <DialogContent>
          <TextField
            inputRef={folderNameInputRef}
            margin="dense"
            label="Folder Name"
            type="text"
            fullWidth
            value={newFolderName}
            onChange={(e) => {
              setNewFolderName(e.target.value);
            }}
            error={!!createError}
            helperText={createError}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                void handleCreateConfirm();
              }
            }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCreateCancel}>Cancel</Button>
          <Button
            onClick={() => void handleCreateConfirm()}
            variant="contained"
            disabled={!newFolderName.trim()}
          >
            Create
          </Button>
        </DialogActions>
      </Dialog>

      {/* Smart Folder Dialog */}
      {activeSdId && (
        <SmartFolderDialog
          open={smartFolderDialog.open}
          mode={smartFolderDialog.mode}
          {...(smartFolderDialog.smartFolderId && {
            smartFolderId: smartFolderDialog.smartFolderId,
          })}
          defaultSdId={activeSdId}
          onClose={() => setSmartFolderDialog({ open: false, mode: 'create' })}
          onSaved={(smartFolderId) => {
            onFolderSelect(`smart-folder:${smartFolderId}`);
          }}
        />
      )}
    </Box>
  );
};

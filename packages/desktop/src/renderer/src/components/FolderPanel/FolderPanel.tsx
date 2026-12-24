/**
 * Folder Panel Component
 *
 * Displays the folder tree navigation with selection and expansion state,
 * plus collapsible sections for Projects, Smart Folders, and Tags.
 * Uses react-resizable-panels for resizable, independently scrollable sections.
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
import { TagsSection } from './TagsSection';
import { ResizeDivider } from './ResizeDivider';
import { SmartFolderPanel } from '../SmartFolderPanel/SmartFolderPanel';
import { SmartFolderDialog } from '../SmartFolderDialog/SmartFolderDialog';

/** Default content area height for each section (in pixels) */
const DEFAULT_SECTION_HEIGHT = 120;

interface FolderPanelProps {
  onOpenSettings?: () => void;
  activeSdId?: string;
  onActiveSdChange?: (sdId: string) => void;
  /** Controlled selected folder ID (lifted state for window isolation) */
  selectedFolderId: string | null;
  /** Callback when folder selection changes */
  onFolderSelect: (folderId: string | null) => void;
  /** Tag filter state */
  tagFilters: Record<string, 'include' | 'exclude'>;
  /** Callback when a tag is selected/toggled */
  onTagSelect: (tagId: string) => void;
  /** Callback to clear all tag filters */
  onClearTagFilters: () => void;
  /** Callback when section layout changes (for persistence) */
  onSectionLayoutChange?: (sizes: number[]) => void;
  /** Initial section sizes in pixels */
  initialSectionSizes?: number[];
  /** Callback to edit a smart folder (opens Advanced Search dialog) */
  onEditSmartFolder?: (smartFolderId: string) => void;
}

export const FolderPanel: React.FC<FolderPanelProps> = ({
  onOpenSettings,
  activeSdId,
  onActiveSdChange,
  selectedFolderId,
  onFolderSelect,
  tagFilters,
  onTagSelect,
  onClearTagFilters,
  onSectionLayoutChange: _onSectionLayoutChange,
  initialSectionSizes: _initialSectionSizes,
  onEditSmartFolder,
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

  // Track collapsed state for sections
  const [projectsCollapsed, setProjectsCollapsed] = useState(false);
  const [smartFoldersCollapsed, setSmartFoldersCollapsed] = useState(false);
  const [tagsCollapsed, setTagsCollapsed] = useState(false);

  // Content area heights (in pixels)
  const [projectsHeight, setProjectsHeight] = useState(DEFAULT_SECTION_HEIGHT);
  const [smartFoldersHeight, setSmartFoldersHeight] = useState(DEFAULT_SECTION_HEIGHT);
  const [tagsHeight, setTagsHeight] = useState(DEFAULT_SECTION_HEIGHT);

  const loadState = useCallback(async (): Promise<void> => {
    try {
      // Load active SD
      const loadedActiveSdId = await window.electronAPI.sd.getActive();
      if (loadedActiveSdId && onActiveSdChange) {
        onActiveSdChange(loadedActiveSdId);
      }

      // Load expanded folders
      const expandedState = await window.electronAPI.appState.get('expandedFolderIds');
      if (expandedState) {
        setExpandedFolderIds(JSON.parse(expandedState) as string[]);
      } else {
        setExpandedFolderIds([]);
      }

      // Load section collapse states
      const [projectsState, smartFoldersState, tagsState] = await Promise.all([
        window.electronAPI.appState.get('projectsSectionExpanded'),
        window.electronAPI.appState.get('smartFoldersSectionExpanded'),
        window.electronAPI.appState.get('tagsSectionExpanded'),
      ]);

      // Restore collapsed states
      if (projectsState === 'false') {
        setProjectsCollapsed(true);
      }
      if (smartFoldersState === 'false') {
        setSmartFoldersCollapsed(true);
      }
      if (tagsState === 'false') {
        setTagsCollapsed(true);
      }

      setStateLoaded(true);
    } catch (err) {
      console.error('Failed to load folder state:', err);
      setStateLoaded(true);
    }
  }, [onActiveSdChange]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  // Listen for folder updates from other windows or file system changes
  useEffect(() => {
    const unsubscribe = window.electronAPI.folder.onUpdated((data) => {
      console.log('[FolderPanel] Received folder:updated event:', data);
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
      if (data.operation === 'setActive') {
        // setActive only changes which SD is active — no folder structure change.
        // The activeSdId prop update (via onActiveSdChange) + useMemo handles the visual.
        // No need to reload folder data.
        if (onActiveSdChange) {
          onActiveSdChange(data.sdId);
        }
        return;
      }
      setRefreshTrigger((prev) => prev + 1);
    });
    return () => {
      unsubscribe();
    };
  }, [onActiveSdChange]);

  // Focus the folder name input when the create dialog opens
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
      onFolderSelect(folderId);
    },
    [onFolderSelect]
  );

  const handleExpandedChange = useCallback((expandedIds: string[]): void => {
    setExpandedFolderIds(expandedIds);
    window.electronAPI.appState
      .set('expandedFolderIds', JSON.stringify(expandedIds))
      .catch((err) => {
        console.error('Failed to save expanded folders:', err);
      });
  }, []);

  const handleActiveSdChange = async (sdId: string): Promise<void> => {
    try {
      onActiveSdChange?.(sdId);
      await window.electronAPI.sd.setActive(sdId);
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
      if (!activeSdId) {
        setCreateError('No active storage directory');
        return;
      }

      let parentId: string | null = null;
      if (selectedFolderId) {
        if (
          selectedFolderId.startsWith('all-notes:') ||
          selectedFolderId.startsWith('recently-deleted:') ||
          selectedFolderId.startsWith('sd:') ||
          selectedFolderId.startsWith('smart-folder:')
        ) {
          parentId = null;
        } else {
          parentId = selectedFolderId;
        }
      }

      const newFolderId = await window.electronAPI.folder.create(
        activeSdId,
        parentId,
        newFolderName
      );

      setCreateDialogOpen(false);
      setNewFolderName('');
      setRefreshTrigger((prev) => prev + 1);

      if (parentId && !expandedFolderIds.includes(parentId)) {
        const newExpanded = [...expandedFolderIds, parentId];
        setExpandedFolderIds(newExpanded);
        window.electronAPI.appState
          .set('expandedFolderIds', JSON.stringify(newExpanded))
          .catch((err) => {
            console.error('Failed to save expanded folders:', err);
          });
      }

      onFolderSelect(newFolderId);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create folder');
    }
  };

  // Section collapse/expand handlers with persistence
  const toggleProjects = useCallback(() => {
    setProjectsCollapsed((prev) => {
      const next = !prev;
      void window.electronAPI.appState.set('projectsSectionExpanded', next ? 'false' : 'true');
      return next;
    });
  }, []);

  const toggleSmartFolders = useCallback(() => {
    setSmartFoldersCollapsed((prev) => {
      const next = !prev;
      void window.electronAPI.appState.set('smartFoldersSectionExpanded', next ? 'false' : 'true');
      return next;
    });
  }, []);

  const toggleTags = useCallback(() => {
    setTagsCollapsed((prev) => {
      const next = !prev;
      void window.electronAPI.appState.set('tagsSectionExpanded', next ? 'false' : 'true');
      return next;
    });
  }, []);

  // Resize handlers - each divider adjusts sections on BOTH sides.
  // Divider 1 (FolderTree | Projects): folder tree is flex:1, so just negate
  // the delta for projects (shrinking projects gives space to folder tree).
  const handleResizeProjects = useCallback((deltaY: number) => {
    setProjectsHeight((prev) => Math.max(40, prev - deltaY));
  }, []);

  // Divider 2 (Projects | SmartFolders): adjust both so folder tree stays same.
  const handleResizeSmartFolders = useCallback((deltaY: number) => {
    setProjectsHeight((prev) => Math.max(40, prev + deltaY));
    setSmartFoldersHeight((prev) => Math.max(40, prev - deltaY));
  }, []);

  // Divider 3 (SmartFolders | Tags): adjust both so folder tree stays same.
  const handleResizeTags = useCallback((deltaY: number) => {
    setSmartFoldersHeight((prev) => Math.max(40, prev + deltaY));
    setTagsHeight((prev) => Math.max(40, prev - deltaY));
  }, []);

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
          flexShrink: 0,
        }}
      >
        <Typography variant="h6">Folders</Typography>
        <Box
          sx={{
            display: 'flex',
            gap: 0.5,
          }}
        >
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

      {/* Sections layout: folder tree absorbs remaining space, sections have fixed heights */}
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {/* Folder Tree - absorbs remaining space */}
        <Box sx={{ flex: 1, overflow: 'auto', minHeight: 60 }}>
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
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Loading folders...
              </Typography>
            </Box>
          )}
        </Box>

        {/* Resize divider between folder tree and projects */}
        <ResizeDivider onDrag={handleResizeProjects} />

        {/* Projects Section - fixed height content */}
        <Box
          sx={{
            flexShrink: 0,
            height: projectsCollapsed ? 'auto' : projectsHeight,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <ProjectsSection collapsed={projectsCollapsed} onToggleCollapse={toggleProjects} />
        </Box>

        {/* Resize divider between projects and smart folders */}
        <ResizeDivider onDrag={handleResizeSmartFolders} />

        {/* Smart Folders Section - fixed height content */}
        <Box
          sx={{
            flexShrink: 0,
            height: smartFoldersCollapsed ? 'auto' : smartFoldersHeight,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <SmartFolderPanel
            activeSdId={activeSdId}
            selectedFolderId={selectedFolderId}
            onFolderSelect={onFolderSelect}
            onCreateClick={() => setSmartFolderDialog({ open: true, mode: 'create' })}
            onEditClick={(smartFolderId) =>
              onEditSmartFolder
                ? onEditSmartFolder(smartFolderId)
                : setSmartFolderDialog({ open: true, mode: 'edit', smartFolderId })
            }
            collapsed={smartFoldersCollapsed}
            onToggleCollapse={toggleSmartFolders}
          />
        </Box>

        {/* Resize divider between smart folders and tags */}
        <ResizeDivider onDrag={handleResizeTags} />

        {/* Tags Section - fixed height content */}
        <Box
          sx={{
            flexShrink: 0,
            height: tagsCollapsed ? 'auto' : tagsHeight,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <TagsSection
            tagFilters={tagFilters}
            onTagSelect={onTagSelect}
            onClearFilters={onClearTagFilters}
            collapsed={tagsCollapsed}
            onToggleCollapse={toggleTags}
          />
        </Box>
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

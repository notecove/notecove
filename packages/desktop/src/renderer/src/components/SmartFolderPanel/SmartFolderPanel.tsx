/**
 * Smart Folders Panel Component
 *
 * Collapsible section in the FolderPanel that lists all smart folders.
 * Clicking a smart folder navigates to its filtered results view.
 */

import React, { useEffect, useState } from 'react';
import {
  Box,
  Typography,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Collapse,
  CircularProgress,
  IconButton,
  Menu,
  MenuItem,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button,
} from '@mui/material';
import {
  ExpandMore as ExpandMoreIcon,
  ChevronRight as ChevronRightIcon,
  Add as AddIcon,
  MoreVert as MoreVertIcon,
  Folder as FolderIcon,
  Star as StarIcon,
  Flag as FlagIcon,
  AccessTime as AccessTimeIcon,
  Archive as ArchiveIcon,
  Inbox as InboxIcon,
  LocalOffer as LocalOfferIcon,
  Bookmark as BookmarkIcon,
  Bolt as BoltIcon,
  FilterAlt as FilterAltIcon,
} from '@mui/icons-material';
import { useSmartFolders } from '../../hooks/useSmartFolders';

const ICON_MAP: Record<string, React.ElementType> = {
  folder: FolderIcon,
  star: StarIcon,
  flag: FlagIcon,
  clock: AccessTimeIcon,
  archive: ArchiveIcon,
  inbox: InboxIcon,
  tag: LocalOfferIcon,
  bookmark: BookmarkIcon,
  lightning: BoltIcon,
  filter: FilterAltIcon,
};

export interface SmartFolderPanelProps {
  activeSdId: string | undefined;
  selectedFolderId: string | null;
  onFolderSelect: (folderId: string | null) => void;
  onCreateClick: () => void;
  onEditClick: (smartFolderId: string) => void;
}

export const SmartFolderPanel: React.FC<SmartFolderPanelProps> = ({
  activeSdId,
  selectedFolderId,
  onFolderSelect,
  onCreateClick,
  onEditClick,
}) => {
  const [expanded, setExpanded] = useState(true);

  // Load persisted expansion state on mount
  useEffect(() => {
    void window.electronAPI.appState.get('smartFoldersSectionExpanded').then((value) => {
      if (value !== null) {
        setExpanded(value !== 'false');
      }
    });
  }, []);

  const { smartFolders, loading } = useSmartFolders(activeSdId);

  // Context menu state
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuFolderId, setMenuFolderId] = useState<string | null>(null);
  const [menuFolderName, setMenuFolderName] = useState<string>('');

  // Delete confirmation dialog state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteFolderId, setDeleteFolderId] = useState<string | null>(null);
  const [deleteFolderName, setDeleteFolderName] = useState<string>('');

  const handleToggle = () => {
    const newExpanded = !expanded;
    setExpanded(newExpanded);
    window.electronAPI.appState
      .set('smartFoldersSectionExpanded', String(newExpanded))
      .catch((err) => {
        console.error('Failed to save smart folders section expanded state:', err);
      });
  };

  const handleMenuOpen = (
    event: React.MouseEvent<HTMLElement>,
    folderId: string,
    folderName: string
  ) => {
    event.stopPropagation();
    setMenuAnchor(event.currentTarget);
    setMenuFolderId(folderId);
    setMenuFolderName(folderName);
  };

  const handleMenuClose = () => {
    setMenuAnchor(null);
    setMenuFolderId(null);
    setMenuFolderName('');
  };

  const handleEdit = () => {
    if (menuFolderId) {
      onEditClick(menuFolderId);
    }
    handleMenuClose();
  };

  const handleDuplicate = async () => {
    if (menuFolderId && activeSdId) {
      try {
        await window.electronAPI.smartFolder.duplicate(menuFolderId, activeSdId);
      } catch (error) {
        console.error('[SmartFolderPanel] Failed to duplicate smart folder:', error);
      }
    }
    handleMenuClose();
  };

  const handleDeleteClick = () => {
    setDeleteFolderId(menuFolderId);
    setDeleteFolderName(menuFolderName);
    setDeleteDialogOpen(true);
    handleMenuClose();
  };

  const handleDeleteConfirm = async () => {
    if (deleteFolderId && activeSdId) {
      try {
        await window.electronAPI.smartFolder.delete(deleteFolderId, activeSdId);
        // If the deleted folder was selected, deselect
        if (selectedFolderId === `smart-folder:${deleteFolderId}`) {
          onFolderSelect(null);
        }
      } catch (error) {
        console.error('[SmartFolderPanel] Failed to delete smart folder:', error);
      }
    }
    setDeleteDialogOpen(false);
    setDeleteFolderId(null);
    setDeleteFolderName('');
  };

  const handleDeleteCancel = () => {
    setDeleteDialogOpen(false);
    setDeleteFolderId(null);
    setDeleteFolderName('');
  };

  return (
    <Box sx={{ borderTop: '1px solid', borderColor: 'divider' }}>
      {/* Section Header */}
      <ListItemButton
        onClick={handleToggle}
        sx={{
          py: 1,
          px: 2,
          '&:hover': {
            backgroundColor: 'action.hover',
          },
        }}
      >
        <ListItemIcon sx={{ minWidth: 28 }}>
          {expanded ? (
            <ExpandMoreIcon sx={{ fontSize: 18 }} />
          ) : (
            <ChevronRightIcon sx={{ fontSize: 18 }} />
          )}
        </ListItemIcon>
        <ListItemText
          primary="Smart Folders"
          primaryTypographyProps={{
            variant: 'subtitle2',
            fontWeight: 600,
          }}
        />
        {smartFolders.length > 0 && (
          <Typography variant="caption" color="text.secondary" sx={{ mr: 1 }}>
            {smartFolders.length}
          </Typography>
        )}
        <IconButton
          size="small"
          onClick={(e) => {
            e.stopPropagation();
            onCreateClick();
          }}
          title="Create smart folder"
          sx={{ p: 0.25 }}
        >
          <AddIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </ListItemButton>

      {/* Smart Folders List */}
      <Collapse in={expanded} timeout="auto">
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
            <CircularProgress size={20} />
          </Box>
        ) : smartFolders.length === 0 ? (
          <Box sx={{ px: 2, py: 1.5 }}>
            <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.8rem' }}>
              No smart folders yet
            </Typography>
          </Box>
        ) : (
          <List dense disablePadding sx={{ pb: 1 }}>
            {smartFolders.map((sf) => {
              const IconComponent = ICON_MAP[sf.icon] || FilterAltIcon;
              const isSelected = selectedFolderId === `smart-folder:${sf.id}`;

              return (
                <ListItemButton
                  key={sf.id}
                  data-testid="smart-folder-sidebar-item"
                  selected={isSelected}
                  onClick={() => onFolderSelect(`smart-folder:${sf.id}`)}
                  sx={{
                    pl: 4,
                    py: 0.5,
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 28 }}>
                    <IconComponent sx={{ fontSize: 16, color: 'primary.main' }} />
                  </ListItemIcon>
                  <ListItemText
                    primary={sf.name}
                    primaryTypographyProps={{
                      variant: 'body2',
                      sx: {
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      },
                    }}
                  />
                  <IconButton
                    size="small"
                    onClick={(e) => handleMenuOpen(e, sf.id, sf.name)}
                    title="More options"
                    sx={{ p: 0.25, opacity: 0.6, '&:hover': { opacity: 1 } }}
                  >
                    <MoreVertIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                </ListItemButton>
              );
            })}
          </List>
        )}
      </Collapse>

      {/* Context Menu */}
      <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={handleMenuClose}>
        <MenuItem onClick={handleEdit}>Edit</MenuItem>
        <MenuItem onClick={() => void handleDuplicate()}>Duplicate</MenuItem>
        <MenuItem onClick={handleDeleteClick}>Delete</MenuItem>
      </Menu>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onClose={handleDeleteCancel} maxWidth="xs" fullWidth>
        <DialogTitle>Delete Smart Folder</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Are you sure you want to delete &ldquo;{deleteFolderName}&rdquo;? This cannot be undone.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleDeleteCancel}>Cancel</Button>
          <Button onClick={() => void handleDeleteConfirm()} color="error">
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

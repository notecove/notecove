/**
 * TypeConfigList Component
 *
 * Manages project task types:
 * - List types with icons
 * - Add/edit/delete types
 * - Reorder types (up/down buttons)
 */

import React, { useState, useCallback } from 'react';
import {
  Box,
  List,
  ListItem,
  ListItemText,
  IconButton,
  Button,
  TextField,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Typography,
  CircularProgress,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import BugReportIcon from '@mui/icons-material/BugReport';
import NewReleasesIcon from '@mui/icons-material/NewReleases';
import BuildIcon from '@mui/icons-material/Build';
import HelpIcon from '@mui/icons-material/Help';
import BookIcon from '@mui/icons-material/Book';
import SecurityIcon from '@mui/icons-material/Security';
import SpeedIcon from '@mui/icons-material/Speed';
import SettingsIcon from '@mui/icons-material/Settings';
import ChecklistIcon from '@mui/icons-material/Checklist';
import type { TypeConfig } from '../../types/electron';

/** Predefined icons for task types, matching shared TASK_TYPE_ICONS */
const TYPE_ICONS: { name: string; icon: React.ReactNode; value: string }[] = [
  { name: 'Bug', icon: <BugReportIcon />, value: 'bug' },
  { name: 'Feature', icon: <NewReleasesIcon />, value: 'feature' },
  { name: 'Chore', icon: <BuildIcon />, value: 'chore' },
  { name: 'Task', icon: <ChecklistIcon />, value: 'task' },
  { name: 'Question', icon: <HelpIcon />, value: 'question' },
  { name: 'Documentation', icon: <BookIcon />, value: 'docs' },
  { name: 'Security', icon: <SecurityIcon />, value: 'security' },
  { name: 'Performance', icon: <SpeedIcon />, value: 'performance' },
  { name: 'Config', icon: <SettingsIcon />, value: 'config' },
];

/** Get icon component for a type icon string */
export function getIconForType(iconValue: string | undefined): React.ReactNode {
  const found = TYPE_ICONS.find((i) => i.value === iconValue);
  return found?.icon ?? <ChecklistIcon />;
}

interface TypeConfigListProps {
  types: TypeConfig[];
  loading: boolean;
  onAdd: (config: { name: string; icon?: string }) => Promise<void>;
  onUpdate: (typeId: string, updates: { name?: string; icon?: string }) => Promise<void>;
  onRemove: (typeId: string) => Promise<void>;
  onReorder: (typeIds: string[]) => Promise<void>;
}

interface EditDialogState {
  open: boolean;
  mode: 'add' | 'edit';
  type: TypeConfig | null;
  name: string;
  icon: string;
}

export const TypeConfigList: React.FC<TypeConfigListProps> = ({
  types,
  loading,
  onAdd,
  onUpdate,
  onRemove,
  onReorder,
}) => {
  const [editDialog, setEditDialog] = useState<EditDialogState>({
    open: false,
    mode: 'add',
    type: null,
    name: '',
    icon: TYPE_ICONS[0]?.value ?? 'chore',
  });
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [typeToDelete, setTypeToDelete] = useState<TypeConfig | null>(null);
  const [saving, setSaving] = useState(false);

  // Sort types by order
  const sortedTypes = [...types].sort((a, b) => a.order - b.order);

  const handleAddClick = useCallback(() => {
    setEditDialog({
      open: true,
      mode: 'add',
      type: null,
      name: '',
      icon: TYPE_ICONS[0]?.value ?? 'chore',
    });
  }, []);

  const handleEditClick = useCallback((type: TypeConfig) => {
    setEditDialog({
      open: true,
      mode: 'edit',
      type,
      name: type.name,
      icon: type.icon ?? 'chore',
    });
  }, []);

  const handleDeleteClick = useCallback((type: TypeConfig) => {
    setTypeToDelete(type);
    setDeleteConfirmOpen(true);
  }, []);

  const handleSave = useCallback(async () => {
    if (!editDialog.name.trim()) return;

    setSaving(true);
    try {
      if (editDialog.mode === 'add') {
        await onAdd({
          name: editDialog.name.trim(),
          icon: editDialog.icon,
        });
      } else if (editDialog.type) {
        await onUpdate(editDialog.type.id, {
          name: editDialog.name.trim(),
          icon: editDialog.icon,
        });
      }
      setEditDialog((prev) => ({ ...prev, open: false }));
    } catch (err) {
      console.error('Failed to save type:', err);
    } finally {
      setSaving(false);
    }
  }, [editDialog, onAdd, onUpdate]);

  const handleDeleteConfirm = useCallback(async () => {
    if (!typeToDelete) return;

    setSaving(true);
    try {
      await onRemove(typeToDelete.id);
      setDeleteConfirmOpen(false);
      setTypeToDelete(null);
    } catch (err) {
      console.error('Failed to delete type:', err);
    } finally {
      setSaving(false);
    }
  }, [typeToDelete, onRemove]);

  const handleMoveUp = useCallback(
    async (index: number) => {
      if (index <= 0) return;
      const newOrder = sortedTypes.map((t, i) => {
        if (i === index - 1) return sortedTypes[index];
        if (i === index) return sortedTypes[index - 1];
        return t;
      });
      await onReorder(newOrder.map((t) => t?.id).filter((id): id is string => id !== undefined));
    },
    [sortedTypes, onReorder]
  );

  const handleMoveDown = useCallback(
    async (index: number) => {
      if (index >= sortedTypes.length - 1) return;
      const newOrder = sortedTypes.map((t, i) => {
        if (i === index) return sortedTypes[index + 1];
        if (i === index + 1) return sortedTypes[index];
        return t;
      });
      await onReorder(newOrder.map((t) => t?.id).filter((id): id is string => id !== undefined));
    },
    [sortedTypes, onReorder]
  );

  if (loading) {
    return (
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          p: 2,
        }}
      >
        <CircularProgress size={24} />
      </Box>
    );
  }

  return (
    <Box>
      <List dense>
        {sortedTypes.map((type, index) => (
          <ListItem
            key={type.id}
            sx={{
              border: 1,
              borderColor: 'divider',
              borderRadius: 1,
              mb: 1,
            }}
          >
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 24,
                height: 24,
                mr: 2,
                color: 'text.secondary',
              }}
            >
              {getIconForType(type.icon)}
            </Box>
            <ListItemText primary={<Typography variant="body1">{type.name}</Typography>} />
            <Box
              sx={{
                display: 'flex',
                gap: 0.5,
              }}
            >
              <IconButton
                size="small"
                onClick={() => {
                  void handleMoveUp(index);
                }}
                disabled={index === 0}
              >
                <ArrowUpwardIcon fontSize="small" />
              </IconButton>
              <IconButton
                size="small"
                onClick={() => {
                  void handleMoveDown(index);
                }}
                disabled={index === sortedTypes.length - 1}
              >
                <ArrowDownwardIcon fontSize="small" />
              </IconButton>
              <IconButton
                size="small"
                onClick={() => {
                  handleEditClick(type);
                }}
              >
                <EditIcon fontSize="small" />
              </IconButton>
              <IconButton
                size="small"
                onClick={() => {
                  handleDeleteClick(type);
                }}
                disabled={sortedTypes.length <= 1}
              >
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Box>
          </ListItem>
        ))}
      </List>

      <Button startIcon={<AddIcon />} onClick={handleAddClick} variant="outlined" size="small">
        Add Type
      </Button>

      {/* Add/Edit Dialog */}
      <Dialog
        open={editDialog.open}
        onClose={() => {
          setEditDialog((prev) => ({ ...prev, open: false }));
        }}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>{editDialog.mode === 'add' ? 'Add Type' : 'Edit Type'}</DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
            <TextField
              label="Name"
              value={editDialog.name}
              onChange={(e) => {
                setEditDialog((prev) => ({ ...prev, name: e.target.value }));
              }}
              fullWidth
              // Opened by a user action; moving focus to the field is the expected behavior
              // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
              autoFocus
              disabled={saving}
            />

            <Box>
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                  mb: 1,
                }}
              >
                Icon
              </Typography>
              <Box
                sx={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 1,
                }}
              >
                {TYPE_ICONS.map((iconDef) => (
                  <Box
                    key={iconDef.value}
                    onClick={() => {
                      setEditDialog((prev) => ({ ...prev, icon: iconDef.value }));
                    }}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: 40,
                      height: 40,
                      borderRadius: 1,
                      cursor: 'pointer',
                      border: editDialog.icon === iconDef.value ? '2px solid' : '1px solid',
                      borderColor: editDialog.icon === iconDef.value ? 'primary.main' : 'divider',
                      bgcolor:
                        editDialog.icon === iconDef.value ? 'action.selected' : 'transparent',
                      color: editDialog.icon === iconDef.value ? 'primary.main' : 'text.secondary',
                      '&:hover': {
                        bgcolor: 'action.hover',
                      },
                    }}
                    title={iconDef.name}
                  >
                    {iconDef.icon}
                  </Box>
                ))}
              </Box>
            </Box>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setEditDialog((prev) => ({ ...prev, open: false }));
            }}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            onClick={() => {
              void handleSave();
            }}
            variant="contained"
            disabled={!editDialog.name.trim() || saving}
            startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            {saving ? 'Saving...' : 'Save'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteConfirmOpen}
        onClose={() => {
          setDeleteConfirmOpen(false);
        }}
      >
        <DialogTitle>Delete Type?</DialogTitle>
        <DialogContent>
          <Typography>Are you sure you want to delete &quot;{typeToDelete?.name}&quot;?</Typography>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              mt: 1,
            }}
          >
            Tasks using this type will need to be updated.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setDeleteConfirmOpen(false);
            }}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            onClick={() => {
              void handleDeleteConfirm();
            }}
            color="error"
            variant="contained"
            disabled={saving}
            startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            {saving ? 'Deleting...' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

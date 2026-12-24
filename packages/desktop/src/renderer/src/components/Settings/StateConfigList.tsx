/**
 * StateConfigList Component
 *
 * Manages project workflow states:
 * - List states with colors
 * - Add/edit/delete states
 * - Reorder states (drag-drop or up/down buttons)
 * - Mark states as terminal (completed)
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
  FormControlLabel,
  Checkbox,
  Typography,
  CircularProgress,
  Chip,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import type { StateConfig } from '../../types/electron';

/** Predefined colors for states */
const STATE_COLORS = [
  { name: 'Gray', value: '#6B7280' },
  { name: 'Blue', value: '#3B82F6' },
  { name: 'Green', value: '#22C55E' },
  { name: 'Yellow', value: '#EAB308' },
  { name: 'Orange', value: '#F97316' },
  { name: 'Red', value: '#EF4444' },
  { name: 'Purple', value: '#8B5CF6' },
  { name: 'Teal', value: '#14B8A6' },
  { name: 'Pink', value: '#EC4899' },
];

interface StateConfigListProps {
  states: StateConfig[];
  loading: boolean;
  onAdd: (config: { name: string; color: string; isTerminal: boolean }) => Promise<void>;
  onUpdate: (
    stateId: string,
    updates: { name?: string; color?: string; isTerminal?: boolean }
  ) => Promise<void>;
  onRemove: (stateId: string) => Promise<void>;
  onReorder: (stateIds: string[]) => Promise<void>;
}

interface EditDialogState {
  open: boolean;
  mode: 'add' | 'edit';
  state: StateConfig | null;
  name: string;
  color: string;
  isTerminal: boolean;
}

export const StateConfigList: React.FC<StateConfigListProps> = ({
  states,
  loading,
  onAdd,
  onUpdate,
  onRemove,
  onReorder,
}) => {
  const [editDialog, setEditDialog] = useState<EditDialogState>({
    open: false,
    mode: 'add',
    state: null,
    name: '',
    color: STATE_COLORS[0]?.value ?? '#6B7280',
    isTerminal: false,
  });
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [stateToDelete, setStateToDelete] = useState<StateConfig | null>(null);
  const [saving, setSaving] = useState(false);

  // Sort states by order
  const sortedStates = [...states].sort((a, b) => a.order - b.order);

  const handleAddClick = useCallback(() => {
    setEditDialog({
      open: true,
      mode: 'add',
      state: null,
      name: '',
      color: STATE_COLORS[0]?.value ?? '#6B7280',
      isTerminal: false,
    });
  }, []);

  const handleEditClick = useCallback((state: StateConfig) => {
    setEditDialog({
      open: true,
      mode: 'edit',
      state,
      name: state.name,
      color: state.color,
      isTerminal: state.isTerminal,
    });
  }, []);

  const handleDeleteClick = useCallback((state: StateConfig) => {
    setStateToDelete(state);
    setDeleteConfirmOpen(true);
  }, []);

  const handleSave = useCallback(async () => {
    if (!editDialog.name.trim()) return;

    setSaving(true);
    try {
      if (editDialog.mode === 'add') {
        await onAdd({
          name: editDialog.name.trim(),
          color: editDialog.color,
          isTerminal: editDialog.isTerminal,
        });
      } else if (editDialog.state) {
        await onUpdate(editDialog.state.id, {
          name: editDialog.name.trim(),
          color: editDialog.color,
          isTerminal: editDialog.isTerminal,
        });
      }
      setEditDialog((prev) => ({ ...prev, open: false }));
    } catch (err) {
      console.error('Failed to save state:', err);
    } finally {
      setSaving(false);
    }
  }, [editDialog, onAdd, onUpdate]);

  const handleDeleteConfirm = useCallback(async () => {
    if (!stateToDelete) return;

    setSaving(true);
    try {
      await onRemove(stateToDelete.id);
      setDeleteConfirmOpen(false);
      setStateToDelete(null);
    } catch (err) {
      console.error('Failed to delete state:', err);
    } finally {
      setSaving(false);
    }
  }, [stateToDelete, onRemove]);

  const handleMoveUp = useCallback(
    async (index: number) => {
      if (index <= 0) return;
      const newOrder = sortedStates.map((s, i) => {
        if (i === index - 1) return sortedStates[index];
        if (i === index) return sortedStates[index - 1];
        return s;
      });
      await onReorder(newOrder.map((s) => s?.id).filter((id): id is string => id !== undefined));
    },
    [sortedStates, onReorder]
  );

  const handleMoveDown = useCallback(
    async (index: number) => {
      if (index >= sortedStates.length - 1) return;
      const newOrder = sortedStates.map((s, i) => {
        if (i === index) return sortedStates[index + 1];
        if (i === index + 1) return sortedStates[index];
        return s;
      });
      await onReorder(newOrder.map((s) => s?.id).filter((id): id is string => id !== undefined));
    },
    [sortedStates, onReorder]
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
        {sortedStates.map((state, index) => (
          <ListItem
            key={state.id}
            sx={{
              border: 1,
              borderColor: 'divider',
              borderRadius: 1,
              mb: 1,
            }}
          >
            <Box
              sx={{
                width: 24,
                height: 24,
                borderRadius: '50%',
                bgcolor: state.color,
                mr: 2,
                flexShrink: 0,
              }}
            />
            <ListItemText
              primary={
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                  }}
                >
                  <Typography variant="body1">{state.name}</Typography>
                  {state.isTerminal && (
                    <Chip
                      icon={<CheckCircleIcon />}
                      label="Terminal"
                      size="small"
                      color="success"
                      variant="outlined"
                    />
                  )}
                </Box>
              }
            />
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
                disabled={index === sortedStates.length - 1}
              >
                <ArrowDownwardIcon fontSize="small" />
              </IconButton>
              <IconButton
                size="small"
                onClick={() => {
                  handleEditClick(state);
                }}
              >
                <EditIcon fontSize="small" />
              </IconButton>
              <IconButton
                size="small"
                onClick={() => {
                  handleDeleteClick(state);
                }}
                disabled={sortedStates.length <= 1}
              >
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Box>
          </ListItem>
        ))}
      </List>

      <Button startIcon={<AddIcon />} onClick={handleAddClick} variant="outlined" size="small">
        Add State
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
        <DialogTitle>{editDialog.mode === 'add' ? 'Add State' : 'Edit State'}</DialogTitle>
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
                Color
              </Typography>
              <Box
                sx={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 1,
                }}
              >
                {STATE_COLORS.map((color) => (
                  <Box
                    key={color.value}
                    onClick={() => {
                      setEditDialog((prev) => ({ ...prev, color: color.value }));
                    }}
                    sx={{
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      bgcolor: color.value,
                      cursor: 'pointer',
                      border: editDialog.color === color.value ? '3px solid' : '1px solid',
                      borderColor: editDialog.color === color.value ? 'primary.main' : 'divider',
                      '&:hover': {
                        opacity: 0.8,
                      },
                    }}
                    title={color.name}
                  />
                ))}
              </Box>
            </Box>

            <FormControlLabel
              control={
                <Checkbox
                  checked={editDialog.isTerminal}
                  onChange={(e) => {
                    setEditDialog((prev) => ({ ...prev, isTerminal: e.target.checked }));
                  }}
                  disabled={saving}
                />
              }
              label="Terminal state (marks task as completed)"
            />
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
        <DialogTitle>Delete State?</DialogTitle>
        <DialogContent>
          <Typography>
            Are you sure you want to delete &quot;{stateToDelete?.name}&quot;?
          </Typography>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              mt: 1,
            }}
          >
            Tasks using this state will need to be updated.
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

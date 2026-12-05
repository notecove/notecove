/**
 * BoardSettingsDialog Component
 *
 * Dialog for creating and editing Kanban boards.
 * Supports both state-based and custom filter-based boards.
 * Phase 4: Kanban (Desktop) - Board Configuration UI
 */

import { useState, useCallback, useEffect } from 'react';
import { generateBase32Id } from '@shared/utils/id-generation';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Box,
  ToggleButtonGroup,
  ToggleButton,
  Typography,
  Divider,
} from '@mui/material';
import { cloneBoardColumns } from '@shared/utils/kanban-board-clone';
import type {
  KanbanBoardConfig,
  KanbanColumnConfig,
  StateConfig,
  TypeConfig,
} from '@notecove/shared';
import { StateColumnConfig } from './StateColumnConfig';
import { CustomColumnConfig } from './CustomColumnConfig';
import type { FilterBuilderTask } from './FilterBuilder';
import { useAllTagNames } from '../../hooks/useAllTagNames';

/** Board-level mutations the dialog can trigger. Grouped since they're always passed together. */
export interface BoardSettingsActions {
  /** Called when the board is saved */
  onSave: (board: KanbanBoardConfig) => void | Promise<void>;
  /** Called when the board is deleted (delete button only shown when editing) */
  onDelete?: (boardId: string) => void | Promise<void>;
  /** Called when the board is duplicated (duplicate button only shown when editing) */
  onDuplicate?: (board: KanbanBoardConfig) => void | Promise<void>;
}

interface BoardSettingsDialogProps {
  /** Whether the dialog is open */
  open: boolean;
  /** Callback when the dialog is closed */
  onClose: () => void;
  /** Save/delete/duplicate callbacks */
  actions: BoardSettingsActions;
  /** Existing board to edit (undefined for new board) */
  board?: KanbanBoardConfig;
  /** Project states (for state-based boards) */
  states: StateConfig[];
  /** Project types (for custom board filtering) */
  types?: TypeConfig[];
  /** Project tasks (for the subtree picker in custom column filters) */
  tasks?: FilterBuilderTask[];
  /** Project ID */
  projectId: string;
  /** Whether this is the only board (prevents deletion) */
  isOnlyBoard?: boolean;
}

export function BoardSettingsDialog({
  open,
  onClose,
  actions,
  board,
  states,
  types,
  tasks,
  projectId: _projectId,
  isOnlyBoard = false,
}: BoardSettingsDialogProps) {
  const { onSave, onDelete, onDuplicate } = actions;
  const isEditing = !!board;
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // Form state
  const [name, setName] = useState(board?.name ?? 'New Board');
  const [boardType, setBoardType] = useState<'state-based' | 'custom'>(
    board?.boardType ?? 'state-based'
  );
  const [columns, setColumns] = useState<KanbanColumnConfig[]>(board?.columns ?? []);
  // Hashtags are only needed for custom (filter) columns
  const tags = useAllTagNames(open && boardType === 'custom');

  // Reset form when dialog opens or board changes
  useEffect(() => {
    setConfirmingDelete(false);
    if (open && board) {
      const initialBoardType = board.boardType;
      setName(board.name);
      setBoardType(initialBoardType);
      setColumns(board.columns);
    } else if (open && !board) {
      // New board
      setName('New Board');
      setBoardType('state-based');
      setColumns(getDefaultColumns(states, 'state-based'));
    }
  }, [open, board, states]);

  // Handle board type change
  const handleBoardTypeChange = useCallback(
    (_event: React.MouseEvent<HTMLElement>, newType: 'state-based' | 'custom' | null) => {
      if (newType) {
        setBoardType(newType);
        // Reset columns to defaults for the new type
        setColumns(getDefaultColumns(states, newType));
      }
    },
    [states]
  );

  // Handle save
  const handleSave = useCallback(() => {
    // A column that lost its sort must say so ('' deletes the key); leaving it out means
    // "unchanged" to the update path.
    const hadSort = new Set(board?.columns.filter((c) => c.sort).map((c) => c.id));
    const savedColumns = columns.map((c) =>
      !c.sort && hadSort.has(c.id) ? { ...c, sort: '' } : c
    );
    const boardConfig: KanbanBoardConfig = {
      id: board?.id ?? generateBase32Id(),
      name: name.trim() || 'Unnamed Board',
      boardType,
      columns: savedColumns,
    };
    void onSave(boardConfig);
    onClose();
  }, [board, name, boardType, columns, onSave, onClose]);

  // Handle duplicate: clones the saved board (not unsaved in-dialog edits), with a fresh
  // board id and fresh custom-column ids; state-based column ids stay equal to their stateId.
  const handleDuplicate = useCallback(() => {
    if (!board || !onDuplicate) return;
    const clonedBoard: KanbanBoardConfig = {
      id: generateBase32Id(),
      name: `Copy of ${board.name}`,
      boardType: board.boardType,
      columns: cloneBoardColumns(board.columns),
    };
    void onDuplicate(clonedBoard);
    onClose();
  }, [board, onDuplicate, onClose]);

  // Handle delete
  const handleDelete = useCallback(() => {
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      return;
    }
    if (board && onDelete) {
      void onDelete(board.id);
      onClose();
    }
  }, [confirmingDelete, board, onDelete, onClose]);

  // Check if form is valid
  const isValid = name.trim().length > 0 && columns.length > 0;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>{isEditing ? 'Edit Board' : 'Create Board'}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3, pt: 1 }}>
          {/* Board Name */}
          <TextField
            label="Board Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            fullWidth
            // Opened by a user action; moving focus to the field is the expected behavior
            // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
            autoFocus
          />

          {/* Board Type Toggle */}
          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
              Board Type
            </Typography>
            <ToggleButtonGroup
              value={boardType}
              exclusive
              onChange={handleBoardTypeChange}
              size="small"
            >
              <ToggleButton value="state-based">State-Based</ToggleButton>
              <ToggleButton value="custom">Custom</ToggleButton>
            </ToggleButtonGroup>
            <Typography variant="caption" sx={{ display: 'block', mt: 1, color: 'text.secondary' }}>
              {boardType === 'state-based'
                ? 'Columns map to workflow states. Dropping a task changes its state.'
                : 'Columns filter tasks by criteria. Tasks can appear based on priority, type, etc.'}
            </Typography>
          </Box>

          <Divider />

          {/* Column Configuration */}
          <Box>
            <Typography variant="subtitle2" sx={{ mb: 2 }}>
              Columns
            </Typography>
            {boardType === 'state-based' ? (
              <StateColumnConfig columns={columns} states={states} onChange={setColumns} />
            ) : (
              <CustomColumnConfig
                columns={columns}
                onChange={setColumns}
                states={states}
                types={types ?? []}
                {...(tasks && { tasks })}
                tags={tags}
              />
            )}
          </Box>
        </Box>
      </DialogContent>
      <DialogActions sx={{ justifyContent: 'space-between' }}>
        <Box sx={{ display: 'flex', gap: 1 }}>
          {isEditing && onDuplicate && <Button onClick={handleDuplicate}>Duplicate Board</Button>}
          {isEditing && onDelete && (
            <Button
              onClick={handleDelete}
              color="error"
              disabled={isOnlyBoard}
              title={isOnlyBoard ? 'Cannot delete the only board' : undefined}
            >
              {confirmingDelete ? 'Confirm Delete' : 'Delete Board'}
            </Button>
          )}
        </Box>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button onClick={handleSave} variant="contained" disabled={!isValid}>
            {isEditing ? 'Save' : 'Create'}
          </Button>
        </Box>
      </DialogActions>
    </Dialog>
  );
}

/**
 * Get default columns for a board type
 */
function getDefaultColumns(
  states: StateConfig[],
  boardType: 'state-based' | 'custom'
): KanbanColumnConfig[] {
  if (boardType === 'state-based') {
    // Create one column per state
    return states
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((state, index) => ({
        id: state.id, // Use state ID as column ID for state-based boards
        name: state.name,
        stateId: state.id,
        color: state.color,
        order: index,
      }));
  } else {
    // Default custom board with some example columns
    return [
      {
        id: generateBase32Id(),
        name: 'All Tasks',
        order: 0,
      },
    ];
  }
}

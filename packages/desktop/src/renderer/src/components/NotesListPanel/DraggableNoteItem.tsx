/**
 * Draggable Note Item Component
 *
 * Wraps a note list item with drag functionality.
 * - Always uses type NOTE so both folder-move drops AND reorder drops work
 * - When manual sort: hovering over other notes triggers reorder; handle shown as visual cue
 * - Dropping on a folder node moves the note (works in any sort mode)
 *
 * Drag items are IMMUTABLE — reorder position is calculated from DOM bounding
 * rects + mouse position (following the KanbanBoard pattern), never by mutating
 * the drag item's index field.
 */

import React, { useRef, useEffect } from 'react';
import { useDrag, useDrop } from 'react-dnd';
import { getEmptyImage } from 'react-dnd-html5-backend';
import { ListItem, ListItemButton, ListItemText, Typography, Box } from '@mui/material';
import {
  PushPin as PushPinIcon,
  Folder as FolderIcon,
  DragIndicator as DragIndicatorIcon,
} from '@mui/icons-material';
import { EmojiText } from '../EmojiText/EmojiText';
import { CardTagChips } from '../CardTagChips';

// Drag types for react-dnd
export const ItemTypes = {
  NOTE: 'note',
  NOTE_REORDER: 'note_reorder',
};

interface Note {
  id: string;
  title: string;
  sdId: string;
  folderId: string | null;
  created: number;
  modified: number;
  deleted: boolean;
  pinned: boolean;
  contentPreview: string;
  contentText: string;
}

interface DraggableNoteItemProps {
  note: Note;
  isMultiSelected: boolean;
  isSingleSelected: boolean;
  selectedNoteIds: Set<string>;
  onClick: (event: React.MouseEvent) => void;
  onDoubleClick?: () => void;
  onContextMenu: (event: React.MouseEvent) => void;
  truncatePreview: (text: string) => string;
  formatDate: (timestamp: number) => string;
  folderPath: string | null;
  tags?: { id: string; name: string }[];
  isManualSort?: boolean;
  onReorder?: (dragId: string, hoverId: string) => void;
  /** Called when drag ends. Pass null to signal cancellation (e.g. folder move). */
  onReorderEnd?: (itemId: string | null) => void;
}

const DraggableNoteItemBase: React.FC<DraggableNoteItemProps> = ({
  note,
  isMultiSelected,
  isSingleSelected,
  selectedNoteIds,
  onClick,
  onDoubleClick,
  onContextMenu,
  truncatePreview,
  formatDate,
  folderPath,
  tags,
  isManualSort = false,
  onReorder,
  onReorderEnd,
}) => {
  const ref = useRef<HTMLLIElement>(null);

  // Refs for values that change during drag — prevents hook recreation
  const onReorderEndRef = useRef(onReorderEnd);
  onReorderEndRef.current = onReorderEnd;
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const isManualSortRef = useRef(isManualSort);
  isManualSortRef.current = isManualSort;

  // Callback refs — always call the latest version; enables memo to skip these props
  const onClickRef = useRef(onClick);
  onClickRef.current = onClick;
  const onContextMenuRef = useRef(onContextMenu);
  onContextMenuRef.current = onContextMenu;
  const onDoubleClickRef = useRef(onDoubleClick);
  onDoubleClickRef.current = onDoubleClick;

  // selectedNoteIds ref — useDrag item factory reads current value without adding to deps
  const selectedNoteIdsRef = useRef(selectedNoteIds);
  selectedNoteIdsRef.current = selectedNoteIds;

  // Always type NOTE so folder drops work. Item is IMMUTABLE after creation.
  const [{ isDragging }, drag, preview] = useDrag(
    () => ({
      type: ItemTypes.NOTE,
      item: () => {
        const ids =
          selectedNoteIdsRef.current.size > 0 && selectedNoteIdsRef.current.has(note.id)
            ? Array.from(selectedNoteIdsRef.current)
            : [note.id];
        return {
          id: note.id,
          // Folder-move data (used by DroppableFolderNode)
          noteIds: ids,
          sdId: note.sdId,
          noteTitle: note.title || 'Untitled Note',
          count: ids.length,
        };
      },
      end: (dragItem, monitor) => {
        if (!dragItem) return;
        if (isManualSortRef.current) {
          const result = monitor.getDropResult<{ reorder?: boolean }>();
          // If dropped on a folder (didDrop but no reorder marker), signal
          // cancel so parent resets optimistic state without persisting.
          const wasFolderDrop = monitor.didDrop() && !result?.reorder;
          onReorderEndRef.current?.(wasFolderDrop ? null : dragItem.id);
        }
      },
      collect: (monitor) => ({
        isDragging: monitor.isDragging(),
      }),
    }),
    [note.id, note.sdId, note.title]
  );

  // Reorder drop zone — accepts NOTE, moves drag item to this item's position
  const [{ isOver }, drop] = useDrop(
    () => ({
      accept: ItemTypes.NOTE,
      hover: (dragItem: { id: string }) => {
        if (!isManualSortRef.current) return;
        if (dragItem.id === note.id) return;
        onReorderRef.current?.(dragItem.id, note.id);
      },
      // Return marker so end() can distinguish reorder drops from folder drops
      drop: () => ({ reorder: true }),
      collect: (monitor) => ({
        isOver: monitor.isOver(),
      }),
    }),
    [note.id]
  );

  // Attach both drag and drop connectors to the ListItem
  drag(drop(ref));

  // Use empty image as drag preview
  useEffect(() => {
    preview(getEmptyImage(), { captureDraggingState: true });
  }, [preview]);

  return (
    <ListItem
      ref={ref}
      disablePadding
      sx={{
        opacity: isDragging ? 0.4 : 1,
        borderTop: isOver && isManualSort ? '2px solid' : undefined,
        borderTopColor: isOver && isManualSort ? 'primary.main' : undefined,
      }}
    >
      <ListItemButton
        selected={isSingleSelected}
        onClick={(e) => onClickRef.current(e)}
        onDoubleClick={onDoubleClick ? () => onDoubleClickRef.current?.() : undefined}
        onContextMenu={(e) => onContextMenuRef.current(e)}
        data-testid="note-list-item"
        data-note-id={note.id}
        sx={{
          paddingY: 1.5,
          paddingX: 2,
          borderBottom: 1,
          borderColor: 'divider',
          backgroundColor: isMultiSelected
            ? 'rgba(33, 150, 243, 0.12)'
            : isSingleSelected
              ? 'action.selected'
              : 'transparent',
          '&:hover': {
            backgroundColor: isMultiSelected ? 'rgba(33, 150, 243, 0.2)' : undefined,
          },
          cursor: 'move',
        }}
      >
        {isManualSort && (
          <Box
            data-testid="note-drag-handle"
            sx={{
              display: 'flex',
              alignItems: 'center',
              mr: 1,
              cursor: 'grab',
              color: 'text.secondary',
              '&:hover': { color: 'text.primary' },
            }}
          >
            <DragIndicatorIcon fontSize="small" />
          </Box>
        )}
        <ListItemText
          slotProps={{ secondary: { component: 'div' } }}
          primary={
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              {note.pinned && (
                <PushPinIcon
                  sx={{
                    fontSize: '1rem',
                    color: 'primary.main',
                  }}
                />
              )}
              <Typography
                variant="subtitle1"
                noWrap
                sx={{ flex: 1 }}
                component="div"
                data-testid="note-title"
              >
                <EmojiText text={note.title || 'Untitled Note'} />
              </Typography>
            </Box>
          }
          secondary={
            <>
              <Typography
                component="span"
                variant="body2"
                sx={{
                  color: 'text.secondary',
                  display: 'block',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                <EmojiText text={truncatePreview(note.contentPreview)} />
              </Typography>
              <Typography
                component="span"
                variant="caption"
                sx={{
                  color: 'text.secondary',
                  display: 'block',
                  marginTop: 0.5,
                }}
              >
                {formatDate(note.modified)}
              </Typography>
              {tags && tags.length > 0 && (
                <Box component="span" sx={{ display: 'block', marginTop: 0.25 }}>
                  <CardTagChips tags={tags} />
                </Box>
              )}
              {folderPath && (
                <Box
                  component="span"
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 0.5,
                    marginTop: 0.25,
                  }}
                >
                  <FolderIcon
                    sx={{
                      fontSize: '0.875rem',
                      color: 'text.secondary',
                    }}
                  />
                  <Typography
                    component="span"
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {folderPath}
                  </Typography>
                </Box>
              )}
            </>
          }
        />
      </ListItemButton>
    </ListItem>
  );
};

function noteItemAreEqual(prev: DraggableNoteItemProps, next: DraggableNoteItemProps): boolean {
  // Callbacks and selectedNoteIds are handled via refs — skip them in comparison.
  // Only re-render when visible/rendering props change.
  if (prev.note !== next.note) {
    // Reference changed — check individual fields (handles inline-constructed objects
    // in smart folder view where the item data is wrapped in a new object each render)
    const p = prev.note;
    const n = next.note;
    if (
      p.id !== n.id ||
      p.title !== n.title ||
      p.modified !== n.modified ||
      p.pinned !== n.pinned ||
      p.contentPreview !== n.contentPreview ||
      p.deleted !== n.deleted
    ) {
      return false;
    }
  }
  return (
    prev.isMultiSelected === next.isMultiSelected &&
    prev.isSingleSelected === next.isSingleSelected &&
    prev.folderPath === next.folderPath &&
    prev.isManualSort === next.isManualSort &&
    prev.tags === next.tags
  );
}

export const DraggableNoteItem = React.memo(DraggableNoteItemBase, noteItemAreEqual);

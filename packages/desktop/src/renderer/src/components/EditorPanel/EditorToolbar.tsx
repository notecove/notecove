/**
 * Editor Toolbar Component
 *
 * Formatting toolbar for TipTap editor with Material-UI buttons.
 * Uses useEditorState for efficient re-rendering on state changes.
 */

import React from 'react';
import { Box, IconButton, Divider, Tooltip, Badge } from '@mui/material';
import {
  FormatBold,
  FormatItalic,
  FormatUnderlined,
  FormatStrikethrough,
  Code,
  DataObject,
  FormatQuote,
  FormatListBulleted,
  FormatListNumbered,
  HorizontalRule,
  Undo,
  Redo,
  CheckBoxOutlineBlank,
  Link,
  AddPhotoAlternate,
  PictureAsPdf,
  Videocam,
  AttachFile,
  TableChart,
  // Table manipulation icons
  AddCircleOutlined,
  RemoveCircleOutlined,
  BorderTop,
  DeleteSweep,
  // Cell alignment icons
  FormatAlignLeft,
  FormatAlignCenter,
  FormatAlignRight,
  // Comment icons
  AddComment,
  Comment,
  // Emoji icon
  EmojiEmotions,
  // Attachments panel icon
  Collections as CollectionsIcon,
  // Page width toggle icons
  WidthWide,
  WidthNormal,
} from '@mui/icons-material';
import { type Editor, useEditorState } from '@tiptap/react';
import {
  canAddRow,
  canAddColumn,
  canDeleteRow,
  canDeleteColumn,
  getTableDimensionsFromEditor,
  TABLE_CONSTRAINTS,
} from './extensions/Table';

// Extended chain commands interface for our custom table commands
interface ExtendedChainCommands {
  setColumnAlignment: (alignment: 'left' | 'center' | 'right') => ExtendedChainCommands;
  run: () => boolean;
}

interface EditorToolbarProps {
  editor: Editor | null;
  /**
   * Callback when the link button is clicked
   * Called with the button element for popover positioning
   */
  onLinkButtonClick?: (buttonElement: HTMLElement) => void;
  /**
   * Callback when the image button is clicked
   * Called with the button element for popover positioning
   */
  onImageButtonClick?: (buttonElement: HTMLElement) => void;
  /**
   * Callback when the PDF button is clicked
   * Opens file picker to select and attach PDF
   */
  onPDFButtonClick?: () => void;
  /**
   * Callback when the video button is clicked
   * Opens file picker to select and attach video
   */
  onVideoButtonClick?: () => void;
  /**
   * Callback when the file attachment button is clicked
   * Opens file picker to select and attach an arbitrary file
   */
  onFileButtonClick?: () => void;
  /**
   * Callback when the table button is clicked
   * Called with the button element for popover positioning
   */
  onTableButtonClick?: (buttonElement: HTMLElement) => void;
  /**
   * Callback when the emoji button is clicked
   * Opens the emoji picker dialog
   */
  onEmojiButtonClick?: () => void;
  /**
   * Callback when the comment button is clicked
   * Called with the current selection info
   */
  onCommentButtonClick?: () => void;
  /**
   * Callback when the "view all comments" button is clicked
   * Opens the comment panel without selecting a specific thread
   */
  onViewCommentsClick?: () => void;
  /**
   * Whether any text is currently selected (for enabling comment button)
   */
  hasTextSelection?: boolean;
  /**
   * Number of open (unresolved) comments for the current note
   */
  commentCount?: number;
  /**
   * When true, hides both comment buttons (add comment + view comments).
   * Used in task editors where comments are managed separately.
   */
  hideCommentButtons?: boolean;
  /**
   * When true, toolbar uses position:sticky so it stays visible as the
   * surrounding scroll container scrolls past the editor metadata.
   */
  sticky?: boolean;
  /**
   * Callback when the attachments panel button is clicked.
   * Toggles the attachments side panel open/closed.
   */
  onAttachmentsPanelClick?: () => void;
  /**
   * Whether wide page mode is on for the current note/task.
   */
  widePageMode?: boolean;
  /**
   * Toggles wide page mode. The toggle button is hidden when not provided.
   */
  onWidePageToggle?: () => void;
  /**
   * True while the stored page width is still loading; disables the toggle so a click
   * can't flip from the default instead of the stored choice.
   */
  widePageLoading?: boolean;
}

/**
 * Selector for editor formatting state.
 * This function extracts all formatting states needed by toolbar buttons.
 * useEditorState only re-renders when the output of this selector changes.
 */
interface EditorFormattingState {
  isBold: boolean;
  isItalic: boolean;
  isUnderline: boolean;
  isStrike: boolean;
  isCode: boolean;
  isLink: boolean;
  isHeading1: boolean;
  isHeading2: boolean;
  isHeading3: boolean;
  isBulletList: boolean;
  isOrderedList: boolean;
  isTaskItem: boolean;
  isBlockquote: boolean;
  isCodeBlock: boolean;
  isTable: boolean;
  canUndo: boolean;
  canRedo: boolean;
  // Table helpers need the full editor to check state
  canAddRow: boolean;
  canAddColumn: boolean;
  canDeleteRow: boolean;
  canDeleteColumn: boolean;
}

export const EditorToolbar: React.FC<EditorToolbarProps> = ({
  editor,
  onLinkButtonClick,
  onImageButtonClick,
  onPDFButtonClick,
  onVideoButtonClick,
  onFileButtonClick,
  onTableButtonClick,
  onEmojiButtonClick,
  onCommentButtonClick,
  onViewCommentsClick,
  hasTextSelection = false,
  commentCount = 0,
  hideCommentButtons = false,
  sticky = false,
  onAttachmentsPanelClick,
  widePageMode = false,
  onWidePageToggle,
  widePageLoading = false,
}) => {
  // Use useEditorState to efficiently track formatting state
  // Only re-renders when these specific values change, not on every transaction
  const editorState = useEditorState<EditorFormattingState | null>({
    editor,
    selector: ({ editor: e }) => {
      if (!e) return null;

      // Check if editor state is available (for tests with mock editors)

      const hasState = Boolean(e.state?.selection);

      return {
        isBold: e.isActive('bold'),
        isItalic: e.isActive('italic'),
        isUnderline: e.isActive('underline'),
        isStrike: e.isActive('strike'),
        isCode: e.isActive('code'),
        isLink: e.isActive('link'),
        isHeading1: e.isActive('heading', { level: 1 }),
        isHeading2: e.isActive('heading', { level: 2 }),
        isHeading3: e.isActive('heading', { level: 3 }),
        isBulletList: e.isActive('bulletList'),
        isOrderedList: e.isActive('orderedList'),
        isTaskItem: e.isActive('taskItem'),
        isBlockquote: e.isActive('blockquote'),
        isCodeBlock: e.isActive('codeBlock'),
        isTable: e.isActive('table'),
        // e.can() throws when commandManager is null during TipTap 3.x initialization
        // even when e.state.selection is already set — wrap in try/catch as the guard
        canUndo:
          hasState &&
          (() => {
            try {
              return e.can().undo();
            } catch {
              return false;
            }
          })(),
        canRedo:
          hasState &&
          (() => {
            try {
              return e.can().redo();
            } catch {
              return false;
            }
          })(),
        // Table operations (require full editor state, guard same as e.can())
        canAddRow:
          hasState &&
          (() => {
            try {
              return canAddRow(e);
            } catch {
              return false;
            }
          })(),
        canAddColumn:
          hasState &&
          (() => {
            try {
              return canAddColumn(e);
            } catch {
              return false;
            }
          })(),
        canDeleteRow:
          hasState &&
          (() => {
            try {
              return canDeleteRow(e);
            } catch {
              return false;
            }
          })(),
        canDeleteColumn:
          hasState &&
          (() => {
            try {
              return canDeleteColumn(e);
            } catch {
              return false;
            }
          })(),
      };
    },
  });

  if (!editor || !editorState) {
    return null;
  }

  // Destructure for cleaner JSX
  const {
    isBold,
    isItalic,
    isUnderline,
    isStrike,
    isCode,
    isLink,
    isHeading1,
    isHeading2,
    isHeading3,
    isBulletList,
    isOrderedList,
    isTaskItem,
    isBlockquote,
    isCodeBlock,
    isTable,
    canUndo,
    canRedo,
  } = editorState;

  /**
   * Handle link button click
   */
  const handleLinkClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (onLinkButtonClick) {
      onLinkButtonClick(event.currentTarget);
    }
  };

  /**
   * Handle image button click
   */
  const handleImageClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (onImageButtonClick) {
      onImageButtonClick(event.currentTarget);
    }
  };

  /**
   * Handle PDF button click
   */
  const handlePDFClick = () => {
    if (onPDFButtonClick) {
      onPDFButtonClick();
    }
  };

  /**
   * Handle video button click
   */
  const handleVideoClick = () => {
    if (onVideoButtonClick) {
      onVideoButtonClick();
    }
  };

  /**
   * Handle file attachment button click
   */
  const handleFileClick = () => {
    if (onFileButtonClick) {
      onFileButtonClick();
    }
  };

  /**
   * Handle table button click
   */
  const handleTableClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (onTableButtonClick) {
      onTableButtonClick(event.currentTarget);
    }
  };

  return (
    <Box
      role="toolbar"
      aria-label="Formatting"
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: 0.5,
        padding: 1,
        borderBottom: 1,
        borderColor: 'divider',
        backgroundColor: 'background.paper',
        ...(sticky && { position: 'sticky', top: 0, zIndex: 10 }),
      }}
    >
      {/* Text Formatting */}
      <Tooltip title="Bold (⌘B)">
        <IconButton
          size="small"
          onClick={() => editor.chain().focus().toggleBold().run()}
          color={isBold ? 'primary' : 'default'}
          aria-label="Bold"
        >
          <FormatBold fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Italic (⌘I)">
        <IconButton
          size="small"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          color={isItalic ? 'primary' : 'default'}
          aria-label="Italic"
        >
          <FormatItalic fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Underline (⌘U)">
        <IconButton
          size="small"
          onClick={() => editor.chain().focus().toggleUnderline().run()}
          color={isUnderline ? 'primary' : 'default'}
          aria-label="Underline"
        >
          <FormatUnderlined fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Strikethrough (⌘⇧X)">
        <IconButton
          size="small"
          onClick={() => editor.chain().focus().toggleStrike().run()}
          color={isStrike ? 'primary' : 'default'}
          aria-label="Strikethrough"
        >
          <FormatStrikethrough fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Code (⌘E)">
        <IconButton
          size="small"
          onClick={() => editor.chain().focus().toggleCode().run()}
          color={isCode ? 'primary' : 'default'}
          aria-label="Inline code"
        >
          <Code fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Insert link (⌘K)">
        <IconButton
          size="small"
          onClick={handleLinkClick}
          color={isLink ? 'primary' : 'default'}
          aria-label="Insert link"
        >
          <Link
            sx={{
              fontSize: 'small',
            }}
          />
        </IconButton>
      </Tooltip>

      <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />

      {/* Headings */}
      <Tooltip title="Heading 1 (⌘⌥1)">
        <IconButton
          size="small"
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          color={isHeading1 ? 'primary' : 'default'}
          sx={{ fontWeight: 'bold', fontSize: '0.9em' }}
          aria-label="Heading 1"
        >
          H1
        </IconButton>
      </Tooltip>
      <Tooltip title="Heading 2 (⌘⌥2)">
        <IconButton
          size="small"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          color={isHeading2 ? 'primary' : 'default'}
          sx={{ fontWeight: 'bold', fontSize: '0.9em' }}
          aria-label="Heading 2"
        >
          H2
        </IconButton>
      </Tooltip>
      <Tooltip title="Heading 3 (⌘⌥3)">
        <IconButton
          size="small"
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          color={isHeading3 ? 'primary' : 'default'}
          sx={{ fontWeight: 'bold', fontSize: '0.9em' }}
          aria-label="Heading 3"
        >
          H3
        </IconButton>
      </Tooltip>

      <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />

      {/* Lists */}
      <Tooltip title="Bullet List (⌘⇧8)">
        <IconButton
          size="small"
          onClick={() => {
            // If on a taskItem in a bulletList, convert to regular listItem
            // Otherwise, toggle bullet list (handles: ordered->bullet, paragraph->bullet, or toggle off)
            if (isTaskItem && isBulletList) {
              editor.chain().focus().convertToListItem().run();
            } else {
              editor.chain().focus().toggleBulletList().run();
            }
          }}
          color={isBulletList ? 'primary' : 'default'}
          aria-label="Bullet list"
        >
          <FormatListBulleted fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Numbered List (⌘⇧7)">
        <IconButton
          size="small"
          onClick={() => {
            // If on a taskItem in an orderedList, convert to regular listItem
            // Otherwise, toggle ordered list (handles: bullet->ordered, paragraph->ordered, or toggle off)
            if (isTaskItem && isOrderedList) {
              editor.chain().focus().convertToListItem().run();
            } else {
              editor.chain().focus().toggleOrderedList().run();
            }
          }}
          color={isOrderedList ? 'primary' : 'default'}
          aria-label="Numbered list"
        >
          <FormatListNumbered fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Toggle Task Item">
        <IconButton
          size="small"
          onClick={() => editor.chain().focus().toggleTaskItem().run()}
          color={isTaskItem ? 'primary' : 'default'}
          aria-label="Task list"
        >
          <CheckBoxOutlineBlank fontSize="small" />
        </IconButton>
      </Tooltip>

      <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />

      {/* Block Elements */}
      <Tooltip title="Blockquote (⌘⇧Q)">
        <IconButton
          size="small"
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          color={isBlockquote ? 'primary' : 'default'}
          aria-label="Blockquote"
        >
          <FormatQuote fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Code block (⌘⇧C)">
        <IconButton
          size="small"
          onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          color={isCodeBlock ? 'primary' : 'default'}
          aria-label="Code block"
        >
          <DataObject fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Horizontal Rule">
        <IconButton
          size="small"
          onClick={() => editor.chain().focus().setHorizontalRule().run()}
          aria-label="Horizontal rule"
        >
          <HorizontalRule fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Insert image (⌘⇧I)">
        <IconButton
          size="small"
          onClick={handleImageClick}
          aria-label="Insert image"
          data-testid="image-button"
        >
          <AddPhotoAlternate fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Insert PDF">
        <IconButton
          size="small"
          onClick={handlePDFClick}
          aria-label="Insert PDF"
          data-testid="pdf-button"
        >
          <PictureAsPdf fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Insert video">
        <IconButton
          size="small"
          onClick={handleVideoClick}
          aria-label="Insert video"
          data-testid="video-button"
        >
          <Videocam fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Attach file">
        <IconButton
          size="small"
          onClick={handleFileClick}
          aria-label="Attach file"
          data-testid="file-button"
        >
          <AttachFile fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Insert emoji (⌘E)">
        <IconButton
          size="small"
          onClick={onEmojiButtonClick}
          aria-label="Insert emoji"
          data-testid="emoji-button"
        >
          <EmojiEmotions fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Insert table">
        <IconButton
          size="small"
          onClick={handleTableClick}
          color={isTable ? 'primary' : 'default'}
          aria-label="Insert table"
          data-testid="table-button"
        >
          <TableChart fontSize="small" />
        </IconButton>
      </Tooltip>

      {!hideCommentButtons && (
        <>
          <Tooltip title={hasTextSelection ? 'Add comment (⌘⌥M)' : 'Select text to add comment'}>
            <span>
              <IconButton
                size="small"
                onClick={onCommentButtonClick}
                disabled={!hasTextSelection}
                aria-label="Add comment"
                data-testid="comment-button"
              >
                <AddComment fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>

          <Tooltip title="View comments">
            <IconButton
              size="small"
              onClick={onViewCommentsClick}
              aria-label="View comments"
              data-testid="view-comments-button"
            >
              <Badge
                badgeContent={commentCount}
                color="primary"
                max={99}
                sx={{
                  '& .MuiBadge-badge': {
                    fontSize: '0.6rem',
                    minWidth: '14px',
                    height: '14px',
                    padding: '0 3px',
                  },
                }}
              >
                <Comment fontSize="small" />
              </Badge>
            </IconButton>
          </Tooltip>
        </>
      )}

      <Tooltip title="View all attachments">
        <IconButton
          size="small"
          onClick={onAttachmentsPanelClick}
          aria-label="View all attachments"
          data-testid="toolbar-attachments-panel-button"
        >
          <CollectionsIcon fontSize="small" />
        </IconButton>
      </Tooltip>

      {/* Table Manipulation - only shown when cursor is in a table */}
      {isTable && (
        <>
          <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />

          <Tooltip title="Add row below (⌘↵)">
            <IconButton
              size="small"
              onClick={() => editorState.canAddRow && editor.chain().focus().addRowAfter().run()}
              disabled={!editorState.canAddRow}
              aria-label="Add row below"
              data-testid="table-add-row-after"
            >
              <AddCircleOutlined fontSize="small" sx={{ transform: 'rotate(0deg)' }} />
              <Box
                component="span"
                sx={{ fontSize: '0.6rem', fontWeight: 'bold', ml: -0.5, mt: 0.5 }}
              >
                R
              </Box>
            </IconButton>
          </Tooltip>

          <Tooltip title="Add column right (⌘⇧↵)">
            <IconButton
              size="small"
              onClick={() =>
                editorState.canAddColumn && editor.chain().focus().addColumnAfter().run()
              }
              disabled={!editorState.canAddColumn}
              aria-label="Add column right"
              data-testid="table-add-col-after"
            >
              <AddCircleOutlined fontSize="small" />
              <Box
                component="span"
                sx={{ fontSize: '0.6rem', fontWeight: 'bold', ml: -0.5, mt: 0.5 }}
              >
                C
              </Box>
            </IconButton>
          </Tooltip>

          <Tooltip title="Delete row (⌘⌫)">
            <IconButton
              size="small"
              onClick={() => {
                if (!editorState.canDeleteRow) return;
                const dims = getTableDimensionsFromEditor(editor);
                if (dims && dims.rows <= TABLE_CONSTRAINTS.MIN_ROWS) {
                  editor.chain().focus().deleteTable().run();
                } else {
                  editor.chain().focus().deleteRow().run();
                }
              }}
              disabled={!editorState.canDeleteRow}
              aria-label="Delete row"
              data-testid="table-delete-row"
            >
              <RemoveCircleOutlined fontSize="small" color="error" />
              <Box
                component="span"
                sx={{ fontSize: '0.6rem', fontWeight: 'bold', ml: -0.5, mt: 0.5 }}
              >
                R
              </Box>
            </IconButton>
          </Tooltip>

          <Tooltip title="Delete column (⌘⇧⌫)">
            <IconButton
              size="small"
              onClick={() => {
                if (!editorState.canDeleteColumn) return;
                const dims = getTableDimensionsFromEditor(editor);
                if (dims && dims.cols <= TABLE_CONSTRAINTS.MIN_COLS) {
                  editor.chain().focus().deleteTable().run();
                } else {
                  editor.chain().focus().deleteColumn().run();
                }
              }}
              disabled={!editorState.canDeleteColumn}
              aria-label="Delete column"
              data-testid="table-delete-col"
            >
              <RemoveCircleOutlined fontSize="small" color="error" />
              <Box
                component="span"
                sx={{ fontSize: '0.6rem', fontWeight: 'bold', ml: -0.5, mt: 0.5 }}
              >
                C
              </Box>
            </IconButton>
          </Tooltip>

          <Tooltip title="Toggle header row">
            <IconButton
              size="small"
              onClick={() => editor.chain().focus().toggleHeaderRow().run()}
              aria-label="Toggle header row"
              data-testid="table-toggle-header"
            >
              <BorderTop fontSize="small" />
            </IconButton>
          </Tooltip>

          <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />

          <Tooltip title="Align column left">
            <IconButton
              size="small"
              onClick={() =>
                (editor.chain().focus() as unknown as ExtendedChainCommands)
                  .setColumnAlignment('left')
                  .run()
              }
              aria-label="Align column left"
              data-testid="table-column-align-left"
            >
              <FormatAlignLeft fontSize="small" />
            </IconButton>
          </Tooltip>

          <Tooltip title="Align column center">
            <IconButton
              size="small"
              onClick={() =>
                (editor.chain().focus() as unknown as ExtendedChainCommands)
                  .setColumnAlignment('center')
                  .run()
              }
              aria-label="Align column center"
              data-testid="table-column-align-center"
            >
              <FormatAlignCenter fontSize="small" />
            </IconButton>
          </Tooltip>

          <Tooltip title="Align column right">
            <IconButton
              size="small"
              onClick={() =>
                (editor.chain().focus() as unknown as ExtendedChainCommands)
                  .setColumnAlignment('right')
                  .run()
              }
              aria-label="Align column right"
              data-testid="table-column-align-right"
            >
              <FormatAlignRight fontSize="small" />
            </IconButton>
          </Tooltip>

          <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />

          <Tooltip title="Delete table">
            <IconButton
              size="small"
              onClick={() => editor.chain().focus().deleteTable().run()}
              aria-label="Delete table"
              data-testid="table-delete"
              color="error"
            >
              <DeleteSweep fontSize="small" />
            </IconButton>
          </Tooltip>
        </>
      )}

      <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />

      {/* Undo/Redo */}
      <Tooltip title="Undo (⌘Z)">
        <IconButton
          size="small"
          onClick={() => editor.chain().focus().undo().run()}
          disabled={!canUndo}
          aria-label="Undo"
          data-testid="undo-button"
        >
          <Undo fontSize="small" />
        </IconButton>
      </Tooltip>

      <Tooltip title="Redo (⌘⇧Z)">
        <IconButton
          size="small"
          onClick={() => editor.chain().focus().redo().run()}
          disabled={!canRedo}
          aria-label="Redo"
          data-testid="redo-button"
        >
          <Redo fontSize="small" />
        </IconButton>
      </Tooltip>

      {onWidePageToggle && (
        <>
          <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
          <Tooltip title={widePageMode ? 'Normal width' : 'Wide page'}>
            <IconButton
              size="small"
              onClick={onWidePageToggle}
              disabled={widePageLoading}
              aria-label={widePageMode ? 'Normal width' : 'Wide page'}
              aria-pressed={widePageMode}
              color={widePageMode ? 'primary' : 'default'}
              data-testid="wide-page-toggle"
            >
              {widePageMode ? <WidthNormal fontSize="small" /> : <WidthWide fontSize="small" />}
            </IconButton>
          </Tooltip>
        </>
      )}
    </Box>
  );
};

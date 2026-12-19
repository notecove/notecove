/**
 * Editor Extensions Configuration
 *
 * Configures all TipTap extensions for the editor.
 * Extracted from TipTapEditor.tsx for maintainability.
 */

import StarterKit from '@tiptap/starter-kit';
import { Extension } from '@tiptap/core';
import { BulletList, OrderedList } from '@tiptap/extension-list';
import Collaboration from '@tiptap/extension-collaboration';
import { SearchAndReplace } from './extensions/SearchAndReplace';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Editor extensions require Yjs types
import * as Y from 'yjs';
import { Hashtag } from './extensions/Hashtag';
import { AtMention } from './extensions/AtMention';
import { Emoji } from './extensions/Emoji';
import { EmojiAutoreplace } from './extensions/EmojiAutoreplace';
import { MentionNode, type MentionNodeAttributes } from './extensions/MentionNode';
import { DateChip } from './extensions/DateChip';
import { InterNoteLink } from './extensions/InterNoteLink';
import { TaskLinkExtension } from './extensions/TaskLink';
import { TicketAutolinkExtension } from './extensions/TicketAutolink';
import { FolderLinkExtension } from './extensions/FolderLink';
import { type PDFNodeAttrs } from './extensions/PDF';
import { type VideoNodeAttrs } from './extensions/Video';
import { type FileNodeAttrs } from './extensions/NotecoveFile';
import { TriStateTaskItem } from './extensions/TriStateTaskItem';
import { WebLink } from './extensions/WebLink';
import { CommentMark } from './extensions/CommentMark';
import { NotecoveImage } from './extensions/Image';
import { NotecovePDF } from './extensions/PDF';
import { NotecoveVideo } from './extensions/Video';
import { NotecoveFile } from './extensions/NotecoveFile';
import { OEmbedUnfurl } from './extensions/OEmbedUnfurl';
import {
  NotecoveTable,
  NotecoveTableRow,
  NotecoveTableHeader,
  NotecoveTableCell,
} from './extensions/Table';
import { TabIndent } from './extensions/TabIndent';
import { NotecoveListItem } from './extensions/NotecoveListItem';
import { MoveBlock } from './extensions/MoveBlock';
import { CutLine } from './extensions/CutLine';
import { NotecoveCodeBlock } from './extensions/CodeBlockLowlight';
import { CollapsibleHeading } from './extensions/CollapsibleHeading';
import { CollapseDecorations } from './extensions/CollapseDecorations';
import { CollapsedHeadingClipboard } from './extensions/CollapsedHeadingClipboard';
import { CitekeyDecoration } from './extensions/CitekeyDecoration';
import { Mathematics } from './extensions/Mathematics';

/**
 * Callbacks interface for extension events.
 * These are passed from the component to configure extension behavior.
 */
export interface EditorExtensionCallbacks {
  /** Called when a mention chip is clicked */
  onMentionClick: (attrs: MentionNodeAttributes, element: HTMLElement) => void;
  /** Called when a date chip is clicked */
  onDateClick: (date: string, from: number, to: number) => void;
  /** Called when an inter-note link is clicked */
  onLinkClick: (noteId: string) => void;
  /** Called when an inter-note link is double-clicked */
  onLinkDoubleClick: (noteId: string) => void;
  /** Called when a comment highlight is clicked */
  onCommentClick: (threadId: string) => void;
  /** Returns the current note ID for same-note heading autocomplete */
  getCurrentNoteId: () => string | null;
  /** Called when "Browse all emojis" button is clicked in autocomplete */
  onEmojiPickerOpen: () => void;
  /** Called when a PDF attachment is clicked to open viewer */
  onPDFOpen?: (attachmentId: string, sdId: string) => void;
  /** Called when a PDF context menu is requested */
  onPDFContextMenu?: (
    mouseX: number,
    mouseY: number,
    attrs: PDFNodeAttrs,
    onUpdateAttrs: (attrs: Partial<PDFNodeAttrs>) => void,
    onDelete: () => void
  ) => void;
  /** Called when a video context menu is requested */
  onVideoContextMenu?: (
    mouseX: number,
    mouseY: number,
    attrs: VideoNodeAttrs,
    onUpdateAttrs: (attrs: Partial<VideoNodeAttrs>) => void,
    onDelete: () => void
  ) => void;
  /** Called when a file attachment context menu is requested */
  onFileContextMenu?: (
    mouseX: number,
    mouseY: number,
    attrs: FileNodeAttrs,
    onUpdateAttrs: (attrs: Partial<FileNodeAttrs>) => void,
    onDelete: () => void
  ) => void;
  /** Get current item type (note or task) */
  getItemType?: () => 'note' | 'task';
  /** Get current item ID (note ID or task ID) */
  getItemId?: () => string | null;
}

/**
 * Creates the extensions array for the TipTap editor.
 *
 * @param yDoc - The Yjs document for collaboration
 * @param callbacks - Event callbacks for extension interactions
 * @returns Array of configured TipTap extensions
 */
export function getEditorExtensions(
  yDoc: Y.Doc,
  callbacks: EditorExtensionCallbacks,
  options?: { showCitekeyDecoration?: boolean }
) {
  return [
    // Use StarterKit but exclude UndoRedo and built-in lists
    // (we'll add custom list extensions that support taskItem)
    StarterKit.configure({
      undoRedo: false, // Collaboration extension handles undo/redo
      bulletList: false, // Use custom version that accepts taskItem
      orderedList: false, // Use custom version that accepts taskItem
      listItem: false, // Use NotecoveListItem with cursor-position-aware Tab
      codeBlock: false, // Use NotecoveCodeBlock with syntax highlighting
      link: false, // Use custom WebLink extension
      heading: false, // Use CollapsibleHeading with collapse/expand toggle and heading IDs
    }),
    // Override strikethrough shortcut to Mod-Shift-x (standard across Google Docs, Notion, etc.)
    // TipTap defaults to Mod-Shift-s which is non-standard
    Extension.create({
      name: 'strikethroughShortcut',
      addKeyboardShortcuts() {
        return {
          'Mod-Shift-x': () => this.editor.commands.toggleStrike(),
        };
      },
    }),
    // Reassign Blockquote from Mod-Shift-b to Mod-Shift-q.
    // Mod-Shift-b is now the global "View Backlinks" panel shortcut (Cmd+Shift+B menu accelerator).
    // Higher priority (200 > default 100) ensures our handler runs before StarterKit's Blockquote.
    Extension.create({
      name: 'blockquoteShortcuts',
      priority: 200,
      addKeyboardShortcuts() {
        return {
          'Mod-Shift-q': () => this.editor.commands.toggleBlockquote(),
          // Return true to mark Mod-Shift-b as handled, preventing StarterKit's blockquote binding.
          'Mod-Shift-b': () => true,
        };
      },
    }),
    // Add collapsible heading extension with toggle button and persistent heading IDs
    CollapsibleHeading,
    // Add decoration plugin for hiding collapsed content
    CollapseDecorations,
    // Include collapsed content (and expand pasted headings) when copying/cutting
    CollapsedHeadingClipboard,
    // Add syntax-highlighted code blocks
    NotecoveCodeBlock,
    // Custom BulletList that accepts both listItem and taskItem
    BulletList.extend({
      content: '(listItem | taskItem)+',
    }),
    // Custom OrderedList that accepts both listItem and taskItem
    OrderedList.extend({
      content: '(listItem | taskItem)+',
    }),
    // Custom ListItem with cursor-position-aware Tab/Shift-Tab
    NotecoveListItem,
    // Note: Underline is now included in StarterKit v3
    // Add tri-state task item extension (list-based checkboxes)
    TriStateTaskItem.configure({
      nested: true, // Allow nesting for sub-tasks
    }),
    // Add Hashtag extension for #tag support
    Hashtag,
    // Add AtMention extension for @date and @mention support
    AtMention,
    // Add Emoji extension for :emoji: support
    Emoji.configure({
      onEmojiPickerOpen: callbacks.onEmojiPickerOpen,
    }),
    // Auto-replace typed emoticons (:) :D :( etc.) with emoji shortcodes
    EmojiAutoreplace,
    // Add MentionNode for inline user mention chips
    MentionNode.configure({
      onMentionClick: callbacks.onMentionClick,
    }),
    // Add DateChip extension for YYYY-MM-DD date styling
    DateChip.configure({
      onDateClick: callbacks.onDateClick,
    }),
    // Add InterNoteLink extension for [[note-id]] support
    InterNoteLink.configure({
      onLinkClick: callbacks.onLinkClick,
      onLinkDoubleClick: callbacks.onLinkDoubleClick,
      getCurrentNoteId: callbacks.getCurrentNoteId,
    }),
    // Add TaskLinkExtension for [[T:PROJECT-abc]] task link support
    TaskLinkExtension,
    // Add TicketAutolinkExtension to auto-link bare "PROJECT-abc" slugs typed as prose
    // into [[T:id|title]] syntax (gh#130). Used by note and task-description editors;
    // task titles use a separate plain-text editor that doesn't call this function.
    TicketAutolinkExtension,
    // Add FolderLinkExtension for [[F:folderId|Path]] folder link support
    FolderLinkExtension,
    // Add CitekeyDecoration extension for @citekey styled inline citations (BibTeX entitlement only)
    ...(options?.showCitekeyDecoration ? [CitekeyDecoration] : []),
    // Add SearchAndReplace extension for in-note search
    SearchAndReplace,
    // Add WebLink extension for http/https links
    WebLink,
    // Add CommentMark extension for highlighting commented text
    CommentMark.configure({
      onCommentClick: callbacks.onCommentClick,
    }),
    // Add NotecoveImage extension for image display
    NotecoveImage.configure({
      getNoteId: callbacks.getCurrentNoteId,
    }),
    // Add NotecovePDF extension for PDF attachments
    NotecovePDF.configure({
      ...(callbacks.onPDFOpen && { onOpenViewer: callbacks.onPDFOpen }),
      ...(callbacks.onPDFContextMenu && { onContextMenu: callbacks.onPDFContextMenu }),
      ...(callbacks.getItemType && { getItemType: callbacks.getItemType }),
      ...(callbacks.getItemId && { getItemId: callbacks.getItemId }),
    }),
    // Add NotecoveVideo extension for video attachments
    NotecoveVideo.configure({
      ...(callbacks.onVideoContextMenu && { onContextMenu: callbacks.onVideoContextMenu }),
      ...(callbacks.getItemType && { getItemType: callbacks.getItemType }),
      ...(callbacks.getItemId && { getItemId: callbacks.getItemId }),
    }),
    // Add NotecoveFile extension for arbitrary file attachments
    NotecoveFile.configure({
      ...(callbacks.onFileContextMenu && { onContextMenu: callbacks.onFileContextMenu }),
      ...(callbacks.getItemType && { getItemType: callbacks.getItemType }),
      ...(callbacks.getItemId && { getItemId: callbacks.getItemId }),
    }),
    // Add OEmbedUnfurl extension for link preview cards
    OEmbedUnfurl,
    // Add Table extensions for table support
    NotecoveTable,
    NotecoveTableRow,
    NotecoveTableHeader,
    NotecoveTableCell,
    // Add MoveBlock extension for Alt-Up/Alt-Down to move blocks
    MoveBlock,
    // Add CutLine extension for Cmd+X to cut current line when no selection
    CutLine,
    // Add Mathematics extension for LaTeX math rendering ($...$ inline, $$...$$ block)
    Mathematics.configure({ katexOptions: { throwOnError: false } }),
    // Collaboration extension binds TipTap to Yjs
    // Use 'content' fragment to match NoteDoc structure
    Collaboration.configure({
      document: yDoc,
      fragment: yDoc.getXmlFragment('content'),
    }),
    // TabIndent handles Tab key for inserting tab characters
    // Must be last so other extensions (Table, ListItem, TaskItem) can handle Tab first
    TabIndent,
  ];
}

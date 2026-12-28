/**
 * CommentEditor Component
 *
 * TipTap-based rich-text composer for comment threads, replies and edits.
 * It is a standalone editor (no Yjs): the result is a serialized ProseMirror doc
 * (`contentJson`) that is stored on the comment and rendered by RichCommentContent.
 *
 * Comment tokens stay plain text inside the doc so the renderer's tokenizer handles
 * them the same way as in legacy comments:
 *   @  → MentionAutocomplete
 *   :  → EmojiAutocomplete (via Popper)
 *   [[ → CommentLinkAutocomplete (notes and tasks)
 *
 * Enter starts a new paragraph, Shift+Enter inserts a line break, Cmd/Ctrl+Enter
 * submits and Escape cancels (or closes an open autocomplete first).
 */

import { Fragment, Slice } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import React, {
  useState,
  useRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  type Ref,
} from 'react';
import {
  Box,
  Popper,
  Paper,
  Popover,
  IconButton,
  Tooltip,
  TextField,
  Button,
  Divider,
  Snackbar,
} from '@mui/material';
import type { SxProps, Theme } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import {
  FormatBold,
  FormatItalic,
  FormatUnderlined,
  StrikethroughS,
  Code,
  Link as LinkIcon,
  FormatListBulleted,
  FormatListNumbered,
  Checklist,
  FormatQuote,
  DataObject,
  Image as ImageIcon,
  AttachFile as AttachFileIcon,
} from '@mui/icons-material';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import { Extension, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';
import { getEmojiRegistry } from '@notecove/shared';
import { commentPlainText, sanitizeCommentDoc } from '@notecove/shared/comments';
import {
  EmojiAutocomplete,
  type EmojiAutocompleteRef,
  type EmojiItem,
} from '../EditorPanel/extensions/EmojiAutocomplete';
import { NotecoveImage } from '../EditorPanel/extensions/Image';
import { NotecoveFile } from '../EditorPanel/extensions/NotecoveFile';
import {
  TicketAutolinkExtension,
  isTicketAutolinkPickerActive,
} from '../EditorPanel/extensions/TicketAutolink';
import { TaskLinkExtension } from '../EditorPanel/extensions/TaskLink';
import { InterNoteLink } from '../EditorPanel/extensions/InterNoteLink';
import {
  getImageMimeType,
  saveMediaForItem,
  pickAndSaveMediaForItem,
} from '../EditorPanel/useEditorImages';
import { MentionAutocomplete, type MentionUser } from './MentionAutocomplete';
import {
  CommentLinkAutocomplete,
  type NoteSuggestion,
  type TaskSuggestion,
} from './CommentLinkAutocomplete';

// ── Trigger detection ─────────────────────────────────────────────────────────

const MENTION_RE = /@(\w*)$/;
const LINK_TASK_RE = /\[\[[Tt]:([^\]\n]*)$/;
const LINK_NOTE_RE = /\[\[(?![Tt]:)([^\]\n]*)$/;
const EMOJI_TRIGGER_RE = /(?:^|\s):([a-zA-Z0-9_+-]{1,})$/;
const COMPLETED_SHORTCODE_RE = /(?:^|\s):([a-zA-Z0-9_+-]+):$/;

type ActiveTrigger =
  | { type: 'emoji'; query: string }
  | { type: 'mention'; query: string }
  | { type: 'link'; query: string; isTask: boolean }
  | null;

interface TriggerRange {
  from: number;
  to: number;
}

// ── Public types ──────────────────────────────────────────────────────────────

export interface CommentDraft {
  /** Serialized, sanitized ProseMirror doc */
  contentJson: string;
  /** Plain text of the doc (used for draft detection and previews) */
  plainText: string;
  /** True when the doc has no text and no embedded content such as images */
  isEmpty: boolean;
}

export interface CommentEditorHandle {
  focus: () => void;
  getDraft: () => CommentDraft;
  clear: () => void;
  /** Insert text at the cursor without running input rules */
  insertText: (text: string) => void;
  /** Type text as a user would, so markdown input rules fire */
  typeText: (text: string) => void;
  selectAll: () => void;
  getEditor: () => Editor | null;
}

interface CommentEditorProps {
  /** Serialized ProseMirror doc of an existing rich comment */
  initialContentJson?: string | null | undefined;
  /** Legacy plain-text content, used when there is no valid initialContentJson */
  initialText?: string | undefined;
  onChange?: (draft: CommentDraft) => void;
  /** Cmd/Ctrl+Enter */
  onSubmit?: () => void;
  onEscape?: () => void;
  /** Parent note/task id; comment images live in its attachment store */
  itemId?: string | null | undefined;
  /** Whether itemId refers to a note or a task (default: 'note') */
  itemType?: 'note' | 'task' | 'channel';
  placeholder?: string;
  /** Accessible name; a placeholder is not a name (WCAG 4.1.2). Defaults to "Comment". */
  ariaLabel?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  minRows?: number;
  maxRows?: number;
  sx?: SxProps<Theme>;
}

// ── Doc helpers ───────────────────────────────────────────────────────────────

type SharedDoc = Parameters<typeof sanitizeCommentDoc>[0];

/** TipTap and shared declare structurally identical JSONContent types that differ in optionality. */
function sanitizeDoc(doc: JSONContent): JSONContent {
  return sanitizeCommentDoc(doc as SharedDoc);
}

const EMPTY_DOC: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] };

function parseDoc(contentJson: string | null | undefined): JSONContent | null {
  if (!contentJson) return null;
  try {
    const parsed: unknown = JSON.parse(contentJson);
    if (parsed && typeof parsed === 'object' && (parsed as JSONContent).type === 'doc') {
      return sanitizeDoc(parsed);
    }
  } catch {
    // Malformed: caller falls back to legacy text
  }
  return null;
}

/** Legacy plain text → doc: one paragraph per line, tokens kept as literal text. */
function textToDoc(text: string): JSONContent {
  if (!text) return EMPTY_DOC;
  return {
    type: 'doc',
    content: text
      .split('\n')
      .map((line) =>
        line
          ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
          : { type: 'paragraph' }
      ),
  };
}

function initialDoc(contentJson: string | null | undefined, text: string | undefined): JSONContent {
  return parseDoc(contentJson) ?? textToDoc(text ?? '');
}

function draftOf(editor: Editor): CommentDraft {
  const doc = sanitizeDoc(editor.getJSON());
  const contentJson = JSON.stringify(doc);
  return {
    contentJson,
    plainText: commentPlainText({ content: '', contentJson }),
    isEmpty: editor.isEmpty,
  };
}

/** Insert saved image ids as notecoveImage nodes at the current selection. */
function insertImageNodes(view: EditorView, imageIds: string[], sdId: string): void {
  const imageNode = view.state.schema.nodes['notecoveImage'];
  if (!imageNode) return;
  // One slice: replacing the selection per node would overwrite the previous image
  const nodes = imageIds.map((imageId) => imageNode.create({ imageId, sdId }));
  const tr = view.state.tr.replaceSelection(new Slice(Fragment.from(nodes), 0, 0));
  view.dispatch(tr);
}

/** Insert a saved generic file attachment as a notecoveFile node at the current selection. */
function insertFileNode(
  view: EditorView,
  file: { attachmentId: string; filename: string; mimeType: string; size: number },
  sdId: string
): void {
  const fileNode = view.state.schema.nodes['notecoveFile'];
  if (!fileNode) return;
  const node = fileNode.create({
    attachmentId: file.attachmentId,
    sdId,
    filename: file.filename,
    mimeType: file.mimeType,
    size: file.size,
  });
  view.dispatch(view.state.tr.replaceSelectionWith(node));
}

/**
 * Save non-image files dropped onto the composer as ordinary attachments of
 * the parent note/task -- the same storage path the main editor's generic-file
 * drop handling uses (window.electronAPI.attachment.addFile), rather than
 * silently discarding them.
 */
async function saveDroppedFiles(
  view: EditorView,
  files: File[],
  itemId: string | null,
  itemType: 'note' | 'task' | 'channel',
  onError?: (message: string) => void
): Promise<void> {
  if (!itemId) {
    console.error('[CommentEditor] No itemId, cannot save dropped file');
    onError?.("Couldn't attach the file: this note or task has not been saved yet.");
    return;
  }
  let sdId: string | null;
  try {
    sdId = await window.electronAPI.sd.getActive();
  } catch (err) {
    console.error('[CommentEditor] Failed to get active SD:', err);
    onError?.("Couldn't attach the dropped file.");
    return;
  }
  if (!sdId) return;
  // Saved in parallel; each file is still inserted as soon as its own save
  // completes, so one file failing doesn't discard files that already saved.
  await Promise.all(
    files.map(async (file) => {
      // In Electron 32+, file.path is not available; use webUtils.getPathForFile instead
      const filePath = window.electronAPI.getPathForFile(file);
      if (!filePath) {
        console.warn('[CommentEditor] No file path available for dropped file:', file.name);
        return;
      }
      try {
        const fileData = await window.electronAPI.attachment.addFile(
          itemType,
          itemId,
          sdId,
          filePath,
          file.type
        );
        // The editor may have unmounted while this save was in flight.
        if (view.isDestroyed) return;
        insertFileNode(view, fileData, sdId);
      } catch (err) {
        console.error('[CommentEditor] Failed to save dropped file:', err);
        onError?.("Couldn't attach the dropped file.");
      }
    })
  );
}

/**
 * Save image files to the media store and insert them. Routed to the parent
 * note's or task's own attachment storage (same path as the main editor) when
 * itemId is known, falling back to the legacy global image store otherwise.
 *
 * Each image is inserted as soon as its own save succeeds, rather than batched
 * at the end, so one file failing doesn't discard images that already saved.
 */
async function saveImageFiles(
  view: EditorView,
  files: File[],
  itemId: string | null,
  itemType: 'note' | 'task' | 'channel',
  onError?: (message: string) => void
): Promise<void> {
  let sdId: string | null;
  try {
    sdId = await window.electronAPI.sd.getActive();
  } catch (err) {
    console.error('[CommentEditor] Failed to get active SD:', err);
    onError?.('Could not reach the active storage directory. The image was not saved.');
    return;
  }
  if (!sdId) return;
  // Saved in parallel; each image is still inserted as soon as its own save
  // completes, so one file failing doesn't discard images that already saved.
  await Promise.all(
    files.map(async (file) => {
      try {
        const data = new Uint8Array(await file.arrayBuffer());
        // file.type is often empty for files dropped from Finder on macOS; getImageMimeType
        // falls back to the filename extension in that case.
        const mimeType = getImageMimeType(file) ?? file.type;
        let imageId: string;
        if (itemId) {
          const result = await saveMediaForItem(sdId, itemId, itemType, data, mimeType, file.name);
          imageId = result.mediaRef;
        } else {
          const result = await window.electronAPI.image.save(sdId, data, mimeType);
          imageId = result.imageId;
        }
        // The editor may have unmounted while this save was in flight.
        if (view.isDestroyed) return;
        insertImageNodes(view, [imageId], sdId);
      } catch (err) {
        console.error('[CommentEditor] Failed to save image:', err);
        onError?.(`Couldn't save the image "${file.name}".`);
      }
    })
  );
}

const SAFE_LINK_PROTOCOLS = ['http', 'https', 'mailto'];

// ── Component ─────────────────────────────────────────────────────────────────

export function CommentEditor({
  ref,
  initialContentJson,
  initialText,
  onChange,
  onSubmit,
  onEscape,
  itemId,
  itemType = 'note',
  placeholder,
  ariaLabel = 'Comment',
  autoFocus = false,
  disabled = false,
  minRows = 2,
  maxRows,
  sx,
}: CommentEditorProps & { ref?: Ref<CommentEditorHandle> }) {
  const theme = useTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const [isFocused, setIsFocused] = useState(false);
  // Surfaces drop/paste/picker failures that previously only logged to the console.
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeTrigger, setActiveTrigger] = useState<ActiveTrigger>(null);
  const triggerRangeRef = useRef<TriggerRange | null>(null);
  const [emojiItems, setEmojiItems] = useState<EmojiItem[]>([]);
  const emojiRef = useRef<EmojiAutocompleteRef | null>(null);
  const [linkAnchor, setLinkAnchor] = useState<HTMLElement | null>(null);
  const [linkUrl, setLinkUrl] = useState('');
  const [, forceToolbarRefresh] = useState(0);

  // Callbacks and trigger state are read through refs: TipTap captures editorProps once.
  const onChangeRef = useRef(onChange);
  const onSubmitRef = useRef(onSubmit);
  const onEscapeRef = useRef(onEscape);
  const activeTriggerRef = useRef<ActiveTrigger>(null);
  const itemIdRef = useRef(itemId);
  itemIdRef.current = itemId;
  const itemTypeRef = useRef(itemType);
  itemTypeRef.current = itemType;
  onChangeRef.current = onChange;
  onSubmitRef.current = onSubmit;
  onEscapeRef.current = onEscape;
  activeTriggerRef.current = activeTrigger;

  const clearActiveTrigger = useCallback(() => {
    setActiveTrigger(null);
    setEmojiItems([]);
    triggerRangeRef.current = null;
  }, []);

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        undoRedo: {},
        link: {
          openOnClick: false,
          autolink: true,
          protocols: SAFE_LINK_PROTOCOLS,
          isAllowedUri: (url: string) => /^(https?:|mailto:)/i.test(url),
        },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      NotecoveImage.configure({ getNoteId: () => itemIdRef.current ?? null }),
      NotecoveFile.configure({
        getItemType: () => itemTypeRef.current,
        getItemId: () => itemIdRef.current ?? null,
      }),
      // Detects bare ticket-slug mentions typed or pasted into comments (gh#130 Phase
      // 4), same as the note/task editor. Must stay after StarterKit above: it
      // overrides StarterKit's undoRedo commands so Undo doesn't immediately
      // re-trigger the live-typing scanner on the text it just restored - see
      // TicketAutolink.ts's addCommands for why that guard can't rely on Yjs state
      // the way the note/task editor's does, since this editor has no Yjs binding.
      TicketAutolinkExtension,
      // Renders [[T:id|title]] text as a live task-link chip (gh#131) instead of raw
      // markup while composing. allowUnfurl: false omits this extension's own "[[T:"
      // Suggestion plugin - CommentLinkAutocomplete (triggered by LINK_TASK_RE above)
      // already covers that autocomplete, so only the decoration plugin is wanted here.
      TaskLinkExtension.configure({ allowUnfurl: false }),
      // Renders [[id|title]] text as a live inter-note-link chip (gh#131) instead of raw
      // markup while composing. allowSuggestion: false omits this extension's own "[["
      // Suggestion plugin for the same reason as TaskLinkExtension above. getCurrentNoteId
      // returns null since the composer has no "current note" concept (same-note heading
      // links aren't produced by CommentLinkAutocomplete), and onLinkClick/onLinkDoubleClick
      // are left unset: navigating away mid-composition isn't part of this fix's scope.
      InterNoteLink.configure({ allowSuggestion: false, getCurrentNoteId: () => null }),
      // Same strikethrough shortcut as the note editor
      Extension.create({
        name: 'commentStrikethroughShortcut',
        addKeyboardShortcuts() {
          return { 'Mod-Shift-x': () => this.editor.commands.toggleStrike() };
        },
      }),
    ],
    []
  );

  const detectTrigger = useCallback(
    (editor: Editor) => {
      const { selection } = editor.state;
      if (!selection.empty) {
        clearActiveTrigger();
        return;
      }
      const $pos = selection.$from;
      if (!$pos.parent.isTextblock || $pos.parent.type.name === 'codeBlock') {
        clearActiveTrigger();
        return;
      }
      const blockStart = $pos.start();
      const textBefore = editor.state.doc.textBetween(blockStart, $pos.pos, '\n', '\0');
      const startOf = (len: number) => $pos.pos - len;

      const taskMatch = LINK_TASK_RE.exec(textBefore);
      if (taskMatch) {
        triggerRangeRef.current = { from: startOf(taskMatch[0].length), to: $pos.pos };
        setActiveTrigger({ type: 'link', query: taskMatch[1] ?? '', isTask: true });
        setEmojiItems([]);
        return;
      }
      const noteMatch = LINK_NOTE_RE.exec(textBefore);
      if (noteMatch) {
        triggerRangeRef.current = { from: startOf(noteMatch[0].length), to: $pos.pos };
        setActiveTrigger({ type: 'link', query: noteMatch[1] ?? '', isTask: false });
        setEmojiItems([]);
        return;
      }
      const mentionMatch = MENTION_RE.exec(textBefore);
      if (mentionMatch) {
        triggerRangeRef.current = { from: startOf(mentionMatch[0].length), to: $pos.pos };
        setActiveTrigger({ type: 'mention', query: mentionMatch[1] ?? '' });
        setEmojiItems([]);
        return;
      }
      const emojiMatch = EMOJI_TRIGGER_RE.exec(textBefore);
      const query = emojiMatch?.[1] ?? '';
      if (emojiMatch && query.length > 0) {
        const results = getEmojiRegistry().search(query, 20);
        const items: EmojiItem[] = results.map((r) => ({ ...r.emoji, score: r.score }));
        if (items.length > 0) {
          // The match may include one leading whitespace character that is not part of the trigger
          const triggerLen = query.length + 1;
          triggerRangeRef.current = { from: $pos.pos - triggerLen, to: $pos.pos };
          setEmojiItems(items);
          setActiveTrigger({ type: 'emoji', query });
          return;
        }
      }
      clearActiveTrigger();
    },
    [clearActiveTrigger]
  );

  const detectTriggerRef = useRef(detectTrigger);
  detectTriggerRef.current = detectTrigger;

  /** Replace a just-typed `:shortcode:` with its emoji when it names a known one. */
  const convertCompletedShortcode = useCallback((editor: Editor): boolean => {
    const { selection } = editor.state;
    if (!selection.empty) return false;
    const $pos = selection.$from;
    if (!$pos.parent.isTextblock || $pos.parent.type.name === 'codeBlock') return false;
    const textBefore = editor.state.doc.textBetween($pos.start(), $pos.pos, '\n', '\0');
    const match = COMPLETED_SHORTCODE_RE.exec(textBefore);
    const shortcode = match?.[1];
    if (!match || !shortcode) return false;
    const emoji = getEmojiRegistry().get(shortcode);
    if (!emoji) return false;
    const from = $pos.pos - (shortcode.length + 2);
    // Custom (image) emoji stay as :shortcode: text; the renderer draws them.
    if (emoji.unicode && !emoji.imageUrl) {
      editor.chain().insertContentAt({ from, to: $pos.pos }, `${emoji.unicode} `).run();
      return true;
    }
    return false;
  }, []);

  const editor = useEditor(
    {
      extensions,
      content: initialDoc(initialContentJson, initialText),
      editable: !disabled,
      immediatelyRender: true,
      editorProps: {
        attributes: {
          role: 'textbox',
          'aria-label': ariaLabel,
          'aria-multiline': 'true',
          ...(placeholder
            ? { 'aria-placeholder': placeholder, 'data-placeholder': placeholder }
            : {}),
        },
        handlePaste: (view, event) => {
          const files = Array.from(event.clipboardData?.items ?? [])
            .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
            .map((item) => item.getAsFile())
            .filter((f): f is File => f !== null);
          if (files.length === 0) return false;
          void saveImageFiles(
            view,
            files,
            itemIdRef.current ?? null,
            itemTypeRef.current,
            setErrorMessage
          );
          return true;
        },
        handleKeyDown: (_view, event) => {
          const trigger = activeTriggerRef.current;

          if (trigger?.type === 'emoji' && emojiRef.current) {
            if (event.key === 'Escape') {
              clearActiveTrigger();
              return true;
            }
            if (
              ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Tab'].includes(
                event.key
              )
            ) {
              if (emojiRef.current.onKeyDown({ event })) return true;
            }
          }

          if ((trigger?.type === 'mention' || trigger?.type === 'link') && event.key === 'Escape') {
            clearActiveTrigger();
            return true;
          }

          // Back off and let TicketAutolinkExtension's own plugin-level handleKeyDown
          // (checked after this view-level one - see prosemirror-view's someProp) close
          // its disambiguation picker instead; it's not one of this editor's own
          // `trigger` types, so without this check Escape would cancel the whole
          // comment instead (gh#130 Phase 4).
          if (event.key === 'Escape' && !trigger && !isTicketAutolinkPickerActive()) {
            onEscapeRef.current?.();
            return true;
          }

          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            onSubmitRef.current?.();
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor: e }) => {
        if (!convertCompletedShortcode(e)) detectTriggerRef.current(e);
        else clearActiveTrigger();
        onChangeRef.current?.(draftOf(e));
      },
      onSelectionUpdate: ({ editor: e }) => {
        forceToolbarRefresh((n) => n + 1);
        detectTriggerRef.current(e);
      },
      onFocus: () => setIsFocused(true),
      onBlur: () => setIsFocused(false),
    },
    []
  );

  // Keep editability in sync
  useEffect(() => {
    editor.setEditable(!disabled);
  }, [editor, disabled]);

  // Document-level drop handler for image files. ProseMirror's own handleDrop editor
  // prop only fires when the drop coordinates resolve to a document position (see
  // posAtCoords in prosemirror-view), which native Finder drops onto padding/whitespace
  // can miss entirely. Listening at the document level, like the note editor does,
  // avoids that and lets us classify files consistently via getImageMimeType.
  useEffect(() => {
    const dropZone = containerRef.current;
    if (!dropZone) return;

    const handleDragOver = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      if (!dropZone.contains(event.target as Node)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    };

    const handleDocumentDrop = (event: DragEvent) => {
      const dataTransfer = event.dataTransfer;
      if (!dataTransfer?.types.includes('Files')) return;
      if (!dropZone.contains(event.target as Node)) return;

      const allFiles = Array.from(dataTransfer.files);
      const imageFiles = allFiles.filter((f) => getImageMimeType(f) !== null);
      const otherFiles = allFiles.filter((f) => getImageMimeType(f) === null);
      if (imageFiles.length === 0 && otherFiles.length === 0) return;

      event.preventDefault();
      event.stopPropagation();
      if (imageFiles.length > 0) {
        void saveImageFiles(
          editor.view,
          imageFiles,
          itemIdRef.current ?? null,
          itemTypeRef.current,
          setErrorMessage
        );
      }
      if (otherFiles.length > 0) {
        void saveDroppedFiles(
          editor.view,
          otherFiles,
          itemIdRef.current ?? null,
          itemTypeRef.current,
          setErrorMessage
        );
      }
    };

    document.addEventListener('dragover', handleDragOver);
    document.addEventListener('drop', handleDocumentDrop);
    return () => {
      document.removeEventListener('dragover', handleDragOver);
      document.removeEventListener('drop', handleDocumentDrop);
    };
  }, [editor]);

  // Report the initial state so parents can compute draft/Save state without typing first
  useEffect(() => {
    onChangeRef.current?.(draftOf(editor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (autoFocus) editor.commands.focus('end');
  }, [editor, autoFocus]);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => {
        editor.commands.focus();
      },
      getDraft: () => draftOf(editor),
      clear: () => {
        editor.commands.clearContent(true);
      },
      insertText: (text: string) => {
        editor.commands.insertContent(text);
      },
      typeText: (text: string) => {
        const { view } = editor;
        for (const ch of text) {
          const { from, to } = view.state.selection;
          const handled = view.someProp('handleTextInput', (f) =>
            f(view, from, to, ch, () => view.state.tr.insertText(ch, from, to))
          );
          if (!handled) view.dispatch(view.state.tr.insertText(ch, from, to));
        }
      },
      selectAll: () => {
        editor.commands.selectAll();
      },
      getEditor: () => editor,
    }),
    [editor]
  );

  // ── Autocomplete selection ────────────────────────────────────────────────

  const replaceTrigger = useCallback(
    (text: string) => {
      const range = triggerRangeRef.current;
      if (!range) {
        clearActiveTrigger();
        return;
      }
      // The cursor may have moved to the end of the query since the range was captured
      const to = Math.max(range.to, editor.state.selection.from);
      editor.chain().focus().insertContentAt({ from: range.from, to }, text).run();
      clearActiveTrigger();
    },
    [editor, clearActiveTrigger]
  );

  const handleEmojiSelect = useCallback(
    ({ shortcode }: { shortcode: string }) => {
      const emoji = getEmojiRegistry().get(shortcode);
      if (emoji?.unicode && !emoji.imageUrl) replaceTrigger(`${emoji.unicode} `);
      else replaceTrigger(`:${shortcode}: `);
    },
    [replaceTrigger]
  );

  const handleMentionSelect = useCallback(
    (user: MentionUser) => replaceTrigger(`${user.handle} `),
    [replaceTrigger]
  );
  const handleNoteSelect = useCallback(
    (note: NoteSuggestion) => replaceTrigger(`[[${note.id}|${note.title}]] `),
    [replaceTrigger]
  );
  const handleTaskSelect = useCallback(
    (task: TaskSuggestion) => replaceTrigger(`[[T:${task.id}|${task.title}]] `),
    [replaceTrigger]
  );

  // ── Link popover ──────────────────────────────────────────────────────────

  const pickImages = async (): Promise<void> => {
    try {
      const sdId = await window.electronAPI.sd.getActive();
      if (!sdId) return;
      const itemId = itemIdRef.current;
      const imageIds = itemId
        ? await pickAndSaveMediaForItem(sdId, itemId, itemTypeRef.current)
        : await window.electronAPI.image.pickAndSave(sdId);
      if (imageIds.length > 0) insertImageNodes(editor.view, imageIds, sdId);
    } catch (err) {
      console.error('[CommentEditor] Failed to pick images:', err);
      setErrorMessage("Couldn't pick images. Please try again.");
    }
  };

  const pickAttachment = async (): Promise<void> => {
    try {
      const itemId = itemIdRef.current;
      if (!itemId) {
        console.error('[CommentEditor] No itemId, cannot attach file');
        setErrorMessage("Couldn't attach a file: this note or task has not been saved yet.");
        return;
      }
      const sdId = await window.electronAPI.sd.getActive();
      if (!sdId) return;
      const fileData = await window.electronAPI.attachment.pickAndAddFile(
        itemTypeRef.current,
        itemId,
        sdId
      );
      if (!fileData) return; // User canceled
      insertFileNode(editor.view, fileData, sdId);
    } catch (err) {
      console.error('[CommentEditor] Failed to pick and attach file:', err);
      setErrorMessage("Couldn't attach the file. Please try again.");
    }
  };

  const openLinkPopover = (anchor: HTMLElement) => {
    setLinkUrl((editor.getAttributes('link')['href'] as string | undefined) ?? '');
    setLinkAnchor(anchor);
  };

  const applyLink = () => {
    const url = linkUrl.trim();
    if (!url) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    } else {
      const href = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
      if (/^(https?:|mailto:)/i.test(href)) {
        editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
      }
    }
    setLinkAnchor(null);
  };

  // ── Styling ───────────────────────────────────────────────────────────────

  const lineHeight = 1.5;
  const paddingY = '8.5px';
  const paddingX = '14px';
  const minHeight = `calc(${minRows} * ${lineHeight}em + 2 * ${paddingY})`;
  const maxHeight = maxRows ? `calc(${maxRows} * ${lineHeight}em + 2 * ${paddingY})` : undefined;
  const borderColor = isFocused ? theme.palette.primary.main : theme.palette.divider;

  const containerSx: SxProps<Theme> = {
    position: 'relative',
    width: '100%',
    border: `${isFocused ? 2 : 1}px solid ${borderColor}`,
    borderRadius: `${theme.shape.borderRadius}px`,
    opacity: disabled ? 0.5 : 1,
    '& .ProseMirror': {
      outline: 'none',
      minHeight,
      maxHeight,
      overflowY: 'auto',
      padding: `${paddingY} ${paddingX}`,
      fontSize: '0.875rem',
      lineHeight,
      fontFamily: theme.typography.fontFamily,
      wordBreak: 'break-word',
      boxSizing: 'border-box',
    },
    '& .ProseMirror p': { margin: 0 },
    '& .ProseMirror ul, & .ProseMirror ol': { margin: 0, paddingLeft: '1.25rem' },
    '& .ProseMirror ul[data-type="taskList"]': { listStyle: 'none', paddingLeft: 0 },
    '& .ProseMirror ul[data-type="taskList"] li': { display: 'flex', gap: '0.5rem' },
    '& .ProseMirror blockquote': {
      margin: 0,
      paddingLeft: '0.75rem',
      borderLeft: `3px solid ${theme.palette.divider}`,
      color: theme.palette.text.secondary,
    },
    '& .ProseMirror pre': {
      margin: 0,
      padding: '0.5rem',
      fontFamily: 'monospace',
      background: theme.palette.action.hover,
      borderRadius: 4,
      overflowX: 'auto',
    },
    '& .ProseMirror code': { fontFamily: 'monospace', background: theme.palette.action.hover },
    '& .ProseMirror a': { color: 'inherit', textDecoration: 'underline' },
    '& .ProseMirror table': { borderCollapse: 'collapse' },
    '& .ProseMirror td, & .ProseMirror th': {
      border: `1px solid ${theme.palette.divider}`,
      padding: '2px 6px',
    },
    // Task/note link chip styling (gh#131) - mirrors tipTapEditorStyles.ts so
    // [[T:id|title]] / [[id|title]] render the same chips here as in the main editor.
    '& .task-link': {
      display: 'inline-flex',
      alignItems: 'center',
      padding: '2px 8px',
      borderRadius: '4px',
      border: '1px solid',
      borderColor: 'var(--task-state-color, ' + theme.palette.divider + ')',
      backgroundColor:
        theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.03)',
      fontSize: '0.9em',
      cursor: 'pointer',
      textDecoration: 'none',
      color: theme.palette.text.primary,
      verticalAlign: 'middle',
      whiteSpace: 'nowrap',
      maxWidth: '400px',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    },
    '& .task-link-loading': { opacity: 0.7, fontStyle: 'italic' },
    '& .task-link-broken': {
      borderColor: theme.palette.error.main,
      color: theme.palette.error.main,
      backgroundColor:
        theme.palette.mode === 'dark' ? 'rgba(244, 67, 54, 0.1)' : 'rgba(244, 67, 54, 0.05)',
      cursor: 'not-allowed',
    },
    '& .task-link-hidden, & .inter-note-link-hidden': {
      fontSize: 0,
      letterSpacing: 0,
      lineHeight: 0,
      color: 'transparent',
      caretColor: 'transparent',
    },
    '& .task-link-near-miss, & .note-link-near-miss': {
      display: 'inline-flex',
      alignItems: 'center',
      padding: '2px 8px',
      borderRadius: '4px',
      border: '1px dashed',
      borderColor: theme.palette.warning.main,
      backgroundColor:
        theme.palette.mode === 'dark' ? 'rgba(255, 152, 0, 0.1)' : 'rgba(255, 152, 0, 0.08)',
      fontSize: '0.9em',
      cursor: 'pointer',
      color: theme.palette.warning.dark,
      verticalAlign: 'middle',
      whiteSpace: 'nowrap',
      maxWidth: '400px',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    },
    '& .inter-note-link': {
      color: theme.palette.secondary.main,
      fontWeight: 500,
      cursor: 'pointer',
      textDecoration: 'none',
      borderBottom: `1px dotted ${theme.palette.secondary.main}`,
    },
    '& .inter-note-link-broken': {
      color: theme.palette.error.main,
      fontWeight: 500,
      cursor: 'not-allowed',
      textDecoration: 'line-through',
      borderBottom: `1px dotted ${theme.palette.error.main}`,
    },
    '& .inter-note-link-heading-broken': {
      color: theme.palette.warning.dark,
      fontWeight: 500,
      cursor: 'pointer',
      textDecoration: 'none',
      borderBottom: `1px dashed ${theme.palette.warning.main}`,
    },
    ...(placeholder
      ? {
          '& .ProseMirror.is-editor-empty p:first-of-type::before, & .ProseMirror p:only-child:has(br.ProseMirror-trailingBreak:only-child)::before':
            {
              content: `"${placeholder}"`,
              color: theme.palette.text.disabled,
              pointerEvents: 'none',
              float: 'left',
              height: 0,
            },
        }
      : {}),
    ...(sx as object),
  };

  const emojiOpen = activeTrigger?.type === 'emoji' && emojiItems.length > 0;

  const toolbarButtons: {
    label: string;
    icon: React.ReactElement;
    active: boolean;
    run: (anchor: HTMLElement) => void;
  }[] = [
    {
      label: 'Bold',
      icon: <FormatBold fontSize="small" />,
      active: editor.isActive('bold'),
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      label: 'Italic',
      icon: <FormatItalic fontSize="small" />,
      active: editor.isActive('italic'),
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: 'Underline',
      icon: <FormatUnderlined fontSize="small" />,
      active: editor.isActive('underline'),
      run: () => editor.chain().focus().toggleUnderline().run(),
    },
    {
      label: 'Strikethrough',
      icon: <StrikethroughS fontSize="small" />,
      active: editor.isActive('strike'),
      run: () => editor.chain().focus().toggleStrike().run(),
    },
    {
      label: 'Code',
      icon: <Code fontSize="small" />,
      active: editor.isActive('code'),
      run: () => editor.chain().focus().toggleCode().run(),
    },
    {
      label: 'Link',
      icon: <LinkIcon fontSize="small" />,
      active: editor.isActive('link'),
      run: openLinkPopover,
    },
    {
      label: 'Bulleted list',
      icon: <FormatListBulleted fontSize="small" />,
      active: editor.isActive('bulletList'),
      run: () => editor.chain().focus().toggleBulletList().run(),
    },
    {
      label: 'Numbered list',
      icon: <FormatListNumbered fontSize="small" />,
      active: editor.isActive('orderedList'),
      run: () => editor.chain().focus().toggleOrderedList().run(),
    },
    {
      label: 'Task list',
      icon: <Checklist fontSize="small" />,
      active: editor.isActive('taskList'),
      run: () => editor.chain().focus().toggleList('taskList', 'taskItem').run(),
    },
    {
      label: 'Quote',
      icon: <FormatQuote fontSize="small" />,
      active: editor.isActive('blockquote'),
      run: () => editor.chain().focus().toggleBlockquote().run(),
    },
    {
      label: 'Code block',
      icon: <DataObject fontSize="small" />,
      active: editor.isActive('codeBlock'),
      run: () => editor.chain().focus().toggleCodeBlock().run(),
    },
    {
      label: 'Image',
      icon: <ImageIcon fontSize="small" />,
      active: false,
      run: () => void pickImages(),
    },
    {
      label: 'Attach file',
      icon: <AttachFileIcon fontSize="small" />,
      active: false,
      run: () => void pickAttachment(),
    },
  ];

  return (
    <Box sx={containerSx} ref={containerRef}>
      <Box
        role="toolbar"
        aria-label="Comment formatting"
        sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', px: 0.5, pt: 0.25 }}
      >
        {toolbarButtons.map((b, i) => (
          <React.Fragment key={b.label}>
            {i === 5 || i === 6 || i === 9 || i === 11 ? (
              <Divider orientation="vertical" flexItem sx={{ mx: 0.25, my: 0.5 }} />
            ) : null}
            <Tooltip title={b.label}>
              <span>
                <IconButton
                  size="small"
                  aria-label={b.label}
                  aria-pressed={b.active}
                  disabled={disabled}
                  // Keep the editor selection: do not let the button steal focus
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => b.run(e.currentTarget)}
                  sx={{ borderRadius: 1, bgcolor: b.active ? 'action.selected' : undefined }}
                >
                  {b.icon}
                </IconButton>
              </span>
            </Tooltip>
          </React.Fragment>
        ))}
      </Box>
      <Divider />

      <EditorContent editor={editor} />

      <Popover
        open={Boolean(linkAnchor)}
        anchorEl={linkAnchor}
        onClose={() => setLinkAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      >
        <Box sx={{ p: 1, display: 'flex', gap: 1, alignItems: 'center' }}>
          <TextField
            size="small"
            label="Link URL"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                applyLink();
              }
            }}
            // eslint-disable-next-line jsx-a11y/no-autofocus -- the popover opens from a user action
            autoFocus
          />
          <Button size="small" onClick={applyLink}>
            Apply
          </Button>
        </Box>
      </Popover>

      {/* Emoji autocomplete */}
      <Popper
        open={emojiOpen}
        anchorEl={containerRef.current}
        placement="bottom-start"
        style={{ zIndex: 1500 }}
        modifiers={[{ name: 'offset', options: { offset: [0, 4] } }]}
      >
        {/* onMouseDown prevents blur before click registers */}
        <Paper elevation={8} onMouseDown={(e) => e.preventDefault()}>
          <EmojiAutocomplete
            ref={emojiRef}
            items={emojiItems}
            command={handleEmojiSelect}
            onClose={clearActiveTrigger}
          />
        </Paper>
      </Popper>

      {activeTrigger?.type === 'mention' && (
        <MentionAutocomplete
          query={activeTrigger.query}
          onSelect={handleMentionSelect}
          onClose={clearActiveTrigger}
          anchorEl={containerRef.current}
        />
      )}

      {activeTrigger?.type === 'link' && (
        <CommentLinkAutocomplete
          query={activeTrigger.query}
          isTask={activeTrigger.isTask}
          onSelectNote={handleNoteSelect}
          onSelectTask={handleTaskSelect}
          onClose={clearActiveTrigger}
          anchorEl={containerRef.current}
        />
      )}

      <Snackbar
        open={errorMessage !== null}
        autoHideDuration={4000}
        onClose={() => {
          setErrorMessage(null);
        }}
        message={errorMessage}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />
    </Box>
  );
}

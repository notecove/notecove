/**
 * iOS Comment Composer (GH #53)
 *
 * A standalone TipTap editor (no Yjs) for composing rich-text comments in a WKWebView.
 * Swift hosts it via ios-comment-composer.html, drives the toolbar through `run()`,
 * and reads the result back as sanitized ProseMirror JSON (`contentJson`).
 *
 * @mentions, :emoji: and [[links]] stay plain text in the doc (as on desktop); the
 * renderers recognise them. Markdown input rules and shortcuts come from StarterKit.
 */

import { Editor, type JSONContent } from '@tiptap/core';
import { StarterKit } from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extension-placeholder';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { sanitizeCommentDoc } from '../comments/rich-content.js';
import { NotecoveImage } from './nodes/image.js';
import { postToSwift } from './swift-bridge.js';
import { iOSTicketAutolink } from './extensions/ticket-autolink.js';

export interface CommentComposerOptions {
  /** Serialized ProseMirror doc to start from (editing an existing comment) */
  contentJson?: string;
  placeholder?: string;
  /** Accessible name of the editable region */
  ariaLabel?: string;
  /** shortcode -> unicode; lets a typed `:shortcode:` become its emoji */
  emojis?: Record<string, string>;
}

/** Marks / nodes whose active state the native toolbar mirrors */
const ACTIVE_STATES = [
  'bold',
  'italic',
  'strike',
  'underline',
  'code',
  'link',
  'bulletList',
  'orderedList',
  'taskList',
  'blockquote',
  'codeBlock',
] as const;

type ComposerTriggerKind = 'mention' | 'emoji' | 'note' | 'task';

interface ComposerTrigger {
  kind: ComposerTriggerKind;
  query: string;
}

// Same triggers as the desktop comment composer
const MENTION_RE = /@(\w*)$/;
const TASK_RE = /\[\[[Tt]:([^\]\n]*)$/;
const NOTE_RE = /\[\[(?![Tt]:)([^\]\n]*)$/;
const EMOJI_RE = /(?:^|\s):([a-zA-Z0-9_+-]{1,})$/;

let editor: Editor | null = null;
/** Document range of the trigger text currently being typed */
let triggerRange: { from: number; to: number } | null = null;

function detectTrigger(e: Editor): ComposerTrigger | null {
  triggerRange = null;
  const { selection } = e.state;
  if (!selection.empty) return null;
  const $pos = selection.$from;
  if (!$pos.parent.isTextblock || $pos.parent.type.name === 'codeBlock') return null;
  const textBefore = e.state.doc.textBetween($pos.start(), $pos.pos, '\n', '\0');
  const at = (len: number): { from: number; to: number } => ({
    from: $pos.pos - len,
    to: $pos.pos,
  });

  const task = TASK_RE.exec(textBefore);
  if (task) {
    triggerRange = at(task[0].length);
    return { kind: 'task', query: task[1] ?? '' };
  }
  const note = NOTE_RE.exec(textBefore);
  if (note) {
    triggerRange = at(note[0].length);
    return { kind: 'note', query: note[1] ?? '' };
  }
  const mention = MENTION_RE.exec(textBefore);
  if (mention) {
    triggerRange = at(mention[0].length);
    return { kind: 'mention', query: mention[1] ?? '' };
  }
  const emoji = EMOJI_RE.exec(textBefore);
  if (emoji?.[1]) {
    // The match may carry one leading whitespace character that is not part of the trigger
    triggerRange = at(emoji[1].length + 1);
    return { kind: 'emoji', query: emoji[1] };
  }
  return null;
}

/** Same shape as desktop's CommentEditor: a completed `:shortcode:` at the caret. */
const COMPLETED_SHORTCODE_RE = /(?:^|\s):([a-zA-Z0-9_+-]+):$/;
let emojiMap: Map<string, string> = new Map();

/** Replace a just-typed `:shortcode:` with its emoji when it names a known one. */
function convertCompletedShortcode(e: Editor): void {
  if (emojiMap.size === 0) return;
  const { selection } = e.state;
  if (!selection.empty) return;
  const $pos = selection.$from;
  if (!$pos.parent.isTextblock || $pos.parent.type.name === 'codeBlock') return;
  const textBefore = e.state.doc.textBetween($pos.start(), $pos.pos, '\n', '\0');
  const shortcode = COMPLETED_SHORTCODE_RE.exec(textBefore)?.[1];
  const unicode = shortcode ? emojiMap.get(shortcode) : undefined;
  if (!shortcode || !unicode) return;
  e.chain()
    .insertContentAt({ from: $pos.pos - (shortcode.length + 2), to: $pos.pos }, `${unicode} `)
    .run();
}

function handleUpdate(): void {
  if (editor) convertCompletedShortcode(editor);
  reportState();
}

function parseDoc(contentJson: string | undefined): JSONContent | undefined {
  if (!contentJson) return undefined;
  try {
    const parsed: unknown = JSON.parse(contentJson);
    if (parsed && typeof parsed === 'object' && (parsed as JSONContent).type === 'doc') {
      return sanitizeCommentDoc(parsed as JSONContent);
    }
  } catch {
    // fall through: start empty
  }
  return undefined;
}

/** True when there is no visible text and no image — whitespace alone doesn't count. */
function isBlank(e: Editor): boolean {
  if (e.isEmpty) return true;
  if (e.state.doc.textContent.trim() !== '') return false;
  let hasImage = false;
  e.state.doc.descendants((node) => {
    if (node.type.name === 'notecoveImage') hasImage = true;
    return !hasImage;
  });
  return !hasImage;
}

function reportState(): void {
  if (!editor) return;
  const active = ACTIVE_STATES.filter((name) => editor?.isActive(name));
  postToSwift('commentComposerState', {
    isEmpty: isBlank(editor),
    active,
    canUndo: editor.can().undo(),
    canRedo: editor.can().redo(),
    trigger: detectTrigger(editor),
  });
}

function requireEditor(): Editor {
  if (!editor) throw new Error('Comment composer is not initialized');
  return editor;
}

export const NoteCoveCommentComposer = {
  init(elementId: string, options: CommentComposerOptions = {}): void {
    NoteCoveCommentComposer.destroy();
    const element = document.getElementById(elementId);
    if (!element) throw new Error(`Element #${elementId} not found`);

    emojiMap = new Map(Object.entries(options.emojis ?? {}));
    const content = parseDoc(options.contentJson);
    editor = new Editor({
      element,
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
          link: { openOnClick: false, autolink: true },
        }),
        // Live-typing "PROJECT-partialId" scanner (gh#130 Phase 8), also wired into the
        // main editor (editor.ts) - see ticket-autolink.ts's file header, including for
        // why this extension's position in this array doesn't affect its addCommands()
        // undo/redo override.
        iOSTicketAutolink,
        TaskList,
        TaskItem.configure({ nested: true }),
        Table.configure({ resizable: false }),
        TableRow,
        TableHeader,
        TableCell,
        NotecoveImage,
        Placeholder.configure({ placeholder: options.placeholder ?? 'Write a comment…' }),
      ],
      ...(content ? { content } : {}),
      editorProps: {
        attributes: {
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': options.ariaLabel ?? 'Comment',
          'aria-placeholder': options.placeholder ?? 'Write a comment…',
        },
      },
      onUpdate: handleUpdate,
      onSelectionUpdate: reportState,
    });
    reportState();
    postToSwift('commentComposerReady');
  },

  /** Sanitized ProseMirror JSON, or '' when the composer is empty. */
  getContentJson(): string {
    const e = requireEditor();
    if (isBlank(e)) return '';
    return JSON.stringify(sanitizeCommentDoc(e.getJSON()));
  },

  /** Insert text at the caret (as typing would, so input handling and conversions apply). */
  insertText(text: string): void {
    const e = requireEditor();
    for (const ch of text) e.commands.insertContent(ch);
  },

  isEmpty(): boolean {
    return isBlank(requireEditor());
  },

  clear(): void {
    requireEditor().commands.clearContent(true);
    reportState();
  },

  focus(): void {
    requireEditor().commands.focus();
  },

  /**
   * Replace the @mention / :emoji: / [[link]] text being typed with the chosen token.
   * No-op when no trigger is active.
   */
  replaceTrigger(text: string): void {
    const e = requireEditor();
    const range = triggerRange;
    if (!range) return;
    // The cursor may have moved to the end of the query since the range was captured
    const to = Math.max(range.to, e.state.selection.from);
    e.chain().focus().insertContentAt({ from: range.from, to }, text).run();
    reportState();
  },

  /**
   * Run a toolbar command. `arg` carries the href for `link` (empty string unsets it)
   * and a JSON attribute object for `insertImage`.
   */
  run(command: string, arg?: string): void {
    const chain = requireEditor().chain().focus();
    switch (command) {
      case 'selectAll':
        chain.selectAll().run();
        break;
      case 'focusEnd':
        chain.focus('end').run();
        break;
      case 'bold':
        chain.toggleBold().run();
        break;
      case 'italic':
        chain.toggleItalic().run();
        break;
      case 'strike':
        chain.toggleStrike().run();
        break;
      case 'underline':
        chain.toggleUnderline().run();
        break;
      case 'code':
        chain.toggleCode().run();
        break;
      case 'bulletList':
        chain.toggleBulletList().run();
        break;
      case 'orderedList':
        chain.toggleOrderedList().run();
        break;
      case 'taskList':
        chain.toggleTaskList().run();
        break;
      case 'blockquote':
        chain.toggleBlockquote().run();
        break;
      case 'codeBlock':
        chain.toggleCodeBlock().run();
        break;
      case 'heading1':
        chain.toggleHeading({ level: 1 }).run();
        break;
      case 'heading2':
        chain.toggleHeading({ level: 2 }).run();
        break;
      case 'heading3':
        chain.toggleHeading({ level: 3 }).run();
        break;
      case 'horizontalRule':
        chain.setHorizontalRule().run();
        break;
      case 'link':
        if (arg) chain.extendMarkRange('link').setLink({ href: arg }).run();
        else chain.extendMarkRange('link').unsetLink().run();
        break;
      case 'insertImage':
        if (arg)
          chain.insertContent({ type: 'notecoveImage', attrs: JSON.parse(arg) as object }).run();
        break;
      case 'undo':
        chain.undo().run();
        break;
      case 'redo':
        chain.redo().run();
        break;
      default:
        throw new Error(`Unknown comment composer command: ${command}`);
    }
    reportState();
  },

  /** Current link href at the cursor ('' when none); used to prefill the link prompt. */
  currentLink(): string {
    const href = requireEditor().getAttributes('link')['href'] as string | undefined;
    return href ?? '';
  },

  destroy(): void {
    editor?.destroy();
    editor = null;
  },
};

declare global {
  interface Window {
    NoteCoveCommentComposer?: typeof NoteCoveCommentComposer;
  }
}
if (typeof window !== 'undefined') {
  window.NoteCoveCommentComposer = NoteCoveCommentComposer;
}

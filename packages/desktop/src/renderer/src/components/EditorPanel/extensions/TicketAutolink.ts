/**
 * TicketAutolink Extension (gh#130)
 *
 * Detects bare "PROJECT-partialId" ticket-slug references typed as plain prose (as
 * opposed to the explicit [[T:id|title]] syntax TaskLink.ts handles) and resolves them
 * live against real tasks:
 *   - Exactly one match → auto-convert the typed text to [[T:id|title]] as its own
 *     undo-coalescable transaction (same closeHistory/stopCapturing pattern as
 *     EmojiAutoreplace.ts).
 *   - More than one match → open a disambiguation picker (reusing TaskSuggestionList)
 *     pre-filled with every match, scoped to the project the user typed.
 *   - No match → leave the text alone.
 *
 * Detection runs on every transaction that changes the document, via the plugin's
 * `view.update` lifecycle (not `handleTextInput`, since - unlike EmojiAutoreplace's
 * single-space delimiter - there is no natural trigger keystroke: a candidate must be
 * re-checked after every character once 3+ base32 chars follow the hyphen).
 *
 * Async resolution is cached by the exact candidate string (Phase 0's `raw`), mirroring
 * TaskLink.ts's near-miss cache-by-unique-string pattern: a still-growing partial id
 * naturally produces a new cache key per keystroke, so already-resolved text is never
 * re-fetched, without needing a time-based debounce.
 *
 * Pasting (gh#130 Phase 3) is handled separately, via `handlePaste` below: a paste can
 * land several complete slug mentions anywhere within the pasted text in one go, unlike
 * live typing's one still-growing candidate right behind the cursor, so the whole pasted
 * string is scanned and every candidate in it resolved - see
 * resolveAndApplyPastedCandidates for how multiple candidates in one paste are applied
 * without needing position-mapping.
 */

import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { closeHistory, undo as pmUndo, redo as pmRedo } from '@tiptap/pm/history';
import { yUndoPluginKey, ySyncPluginKey } from '@tiptap/y-tiptap';
import { ReactRenderer } from '@tiptap/react';
import {
  findTicketSlugCandidates,
  decideTicketAutolink,
  formatTaskLinkSyntax,
  type TicketSlugCandidate,
  type SlugResolutionResult,
  type SlugMatch,
} from '@notecove/shared';
import {
  TaskSuggestionList,
  type TaskSuggestionListRef,
  type TaskSuggestionItem,
} from './TaskSuggestionList';
import { createFloatingPopup, type FloatingPopup } from './utils/floating-popup';

// The plugin's state tracks only whether the most recently applied transaction was our
// own synthetic raw-text paste insert (see handlePaste below), so `update()` can skip
// re-running the live-typing scanner over it - that insert is already being scanned in
// full by resolveAndApplyPastedCandidates, and letting both paths act on the same text
// races them against each other.
const ticketAutolinkKey = new PluginKey<boolean>('ticketAutolink');

// True for the duration of our own undo/redo command (see addCommands below), so
// update()'s guard can suppress exactly the one re-scan that would otherwise fire
// synchronously when undo/redo restores a previously auto-converted slug's bare text.
// This is the Yjs-independent equivalent of isUndoRedoTransaction: prosemirror-history's
// undo/redo produce a transaction with no distinguishing meta of their own to check
// after the fact, unlike y-tiptap's isUndoRedoOperation - and that guard is a permanent
// no-op wherever there's no Yjs binding at all, such as CommentEditor.tsx's standalone
// composer (gh#130 Phase 4).
let performingUndoRedo = false;

// Resolution results, cached forever by `${projectSlugPrefix}:${raw}` so an
// already-resolved candidate string is never re-fetched even if revisited.
const resolutionCache = new Map<string, SlugResolutionResult>();
const pendingFetches = new Set<string>();

// Known project slug prefixes, fetched lazily per renderer process and reused by every
// editor instance - deliberately not a synchronous cache built ahead of time. Kept live
// (rather than fetched once and frozen) by subscribing to project create/restore/
// delete/purge events below, since a project created mid-session must become
// recognizable without requiring an app restart.
let knownProjectSlugPrefixes: Set<string> | null = null;
let projectPrefixesFetchPromise: Promise<Set<string>> | null = null;
let subscribedToProjectChanges = false;

function invalidateKnownProjectSlugPrefixes(): void {
  knownProjectSlugPrefixes = null;
  projectPrefixesFetchPromise = null;
  void getKnownProjectSlugPrefixes();
}

function subscribeToProjectChangesOnce(): void {
  if (subscribedToProjectChanges) {
    return;
  }
  subscribedToProjectChanges = true;
  window.electronAPI.project.onCreated(invalidateKnownProjectSlugPrefixes);
  window.electronAPI.project.onRestored(invalidateKnownProjectSlugPrefixes);
  window.electronAPI.project.onDeleted(invalidateKnownProjectSlugPrefixes);
  window.electronAPI.project.onPurged(invalidateKnownProjectSlugPrefixes);
}

async function getKnownProjectSlugPrefixes(): Promise<Set<string>> {
  subscribeToProjectChangesOnce();
  if (knownProjectSlugPrefixes) {
    return knownProjectSlugPrefixes;
  }
  if (!projectPrefixesFetchPromise) {
    projectPrefixesFetchPromise = window.electronAPI.project
      .list()
      .then((projects) => {
        const prefixes = new Set(projects.map((project) => project.slugPrefix.toLowerCase()));
        knownProjectSlugPrefixes = prefixes;
        return prefixes;
      })
      .catch((error: unknown) => {
        console.error('[TicketAutolink] Failed to fetch known project slug prefixes:', error);
        projectPrefixesFetchPromise = null;
        return new Set<string>();
      });
  }
  return projectPrefixesFetchPromise;
}

/** Currently-open disambiguation picker, if any. Only one candidate can be live at a time. */
let activePicker: {
  popup: FloatingPopup;
  component: ReactRenderer;
} | null = null;

function destroyActivePicker(): void {
  if (activePicker) {
    activePicker.popup.destroy();
    activePicker.component.destroy();
    activePicker = null;
  }
}

/**
 * True while the disambiguation picker is open. A host editor whose own view-level
 * `editorProps.handleKeyDown` treats Escape as "cancel/close the whole editor" (e.g.
 * CommentEditor.tsx) must check this and back off, since ProseMirror checks the view's
 * own direct props before any plugin's - see prosemirror-view's `someProp` - so without
 * this check that handler would always win and the picker's own Escape-to-close (below)
 * would never run.
 */
export function isTicketAutolinkPickerActive(): boolean {
  return activePicker !== null;
}

/** Reset all module-level state. Exported for test isolation only. */
export function resetTicketAutolinkStateForTests(): void {
  resolutionCache.clear();
  pendingFetches.clear();
  knownProjectSlugPrefixes = null;
  projectPrefixesFetchPromise = null;
  subscribedToProjectChanges = false;
  destroyActivePicker();
}

function clientRectAt(view: EditorView, pos: number): () => DOMRect | null {
  return () => {
    const coords = view.coordsAtPos(pos);
    return {
      x: coords.left,
      y: coords.top,
      left: coords.left,
      right: coords.right,
      top: coords.top,
      bottom: coords.bottom,
      width: coords.right - coords.left,
      height: coords.bottom - coords.top,
    } as DOMRect;
  };
}

function applyAutoLink(
  view: EditorView,
  from: number,
  to: number,
  match: { taskId: string; title: string }
): void {
  const replacement = formatTaskLinkSyntax(match.taskId, match.title);

  const yUndoState = yUndoPluginKey.getState(view.state);
  if (yUndoState?.undoManager) {
    yUndoState.undoManager.stopCapturing();
  }

  view.dispatch(
    closeHistory(view.state.tr.insertText(replacement, from, to).setMeta('ticketAutolink', true))
  );
}

/**
 * True if the most recent transaction that changed the doc was itself an undo or redo
 * (y-tiptap's ySyncPlugin tags such transactions via `isUndoRedoOperation`). Without this
 * guard, undoing an auto-link conversion puts the bare slug text back in the document,
 * which the live-typing scanner immediately re-detects and re-converts - making a single
 * Undo appear to do nothing.
 */
function isUndoRedoTransaction(view: EditorView): boolean {
  const meta = ySyncPluginKey.getState(view.state)?.isUndoRedoOperation;
  return !!meta;
}

function openAmbiguousPicker(
  view: EditorView,
  editor: Editor,
  from: number,
  to: number,
  matches: SlugMatch[]
): void {
  destroyActivePicker();

  const items: TaskSuggestionItem[] = matches.map((match) => ({
    id: match.taskId,
    slug: match.slug.short,
    title: match.title,
    stateName: '',
    stateColor: 'transparent',
  }));

  const command = (item: TaskSuggestionItem): void => {
    if (view.isDestroyed) return;
    applyAutoLink(view, from, to, { taskId: item.id, title: item.title });
    destroyActivePicker();
    view.focus();
  };

  const component = new ReactRenderer(TaskSuggestionList, {
    editor,
    props: { items, command },
  });

  const popup = createFloatingPopup({
    getReferenceClientRect: clientRectAt(view, to),
    content: component.element,
    onClickOutside: destroyActivePicker,
  });

  activePicker = { popup, component };
}

/** True if the cursor sits inside an inline-code span or a code block. */
function isInCodeContext(view: EditorView): boolean {
  const { $from } = view.state.selection;
  if ($from.parent.type.name === 'codeBlock') {
    return true;
  }
  return $from.marks().some((mark) => mark.type.name === 'code');
}

async function resolveCandidate(
  view: EditorView,
  editor: Editor,
  candidate: TicketSlugCandidate,
  cacheKey: string
): Promise<void> {
  try {
    const result = await window.electronAPI.task.resolveSlugPrefix(
      candidate.projectSlugPrefix,
      candidate.partialId
    );
    resolutionCache.set(cacheKey, result);
    applyResolution(view, editor, candidate, result);
  } catch (error) {
    console.error('[TicketAutolink] Failed to resolve slug candidate:', error);
  } finally {
    pendingFetches.delete(cacheKey);
  }
}

function applyResolution(
  view: EditorView,
  editor: Editor,
  candidate: TicketSlugCandidate,
  result: SlugResolutionResult
): void {
  const decision = decideTicketAutolink(result.matches.length);
  if (decision === 'none' || view.isDestroyed) {
    return;
  }

  // Re-locate the candidate in the live document - it may have moved, or no longer be
  // the text right behind the cursor, since this async resolution started.
  const { $from } = view.state.selection;
  if (!view.state.selection.empty || isInCodeContext(view)) {
    return;
  }
  const cursorPos = $from.pos;
  const blockStart = $from.start();
  const textBefore = view.state.doc.textBetween(blockStart, cursorPos);
  if (!textBefore.endsWith(candidate.raw)) {
    return;
  }
  const from = cursorPos - candidate.raw.length;
  const to = cursorPos;

  if (decision === 'auto-link') {
    const match = result.matches[0];
    if (match) {
      applyAutoLink(view, from, to, match);
    }
  } else {
    openAmbiguousPicker(view, editor, from, to, result.matches);
  }
}

/**
 * Resolve every candidate found in a just-pasted run of plain text and apply the
 * conversions once all of them have resolved. Unlike `checkForCandidate` (which only
 * ever considers the single candidate immediately behind the cursor, since live typing
 * grows one candidate at a time), a paste can land several complete slug mentions in one
 * go, anywhere within the pasted text - so every candidate the Phase 0 scanner finds in
 * it is resolved and, where unique, converted.
 *
 * Candidates are applied right-to-left in one combined transaction: replacing a later
 * range never shifts the positions of an earlier (lower) one, so every candidate's
 * original offset stays valid throughout, with no position-mapping needed. If more than
 * one candidate turns out ambiguous, only the leftmost opens an interactive picker -
 * additional ones are left as plain text rather than queuing multiple pickers.
 */
async function resolveAndApplyPastedCandidates(
  view: EditorView,
  editor: Editor,
  pasteStart: number,
  pastedText: string,
  candidates: TicketSlugCandidate[]
): Promise<void> {
  const resolved = await Promise.all(
    candidates.map(async (candidate) => {
      const cacheKey = `${candidate.projectSlugPrefix}:${candidate.raw}`;
      let result = resolutionCache.get(cacheKey);
      if (!result) {
        try {
          result = await window.electronAPI.task.resolveSlugPrefix(
            candidate.projectSlugPrefix,
            candidate.partialId
          );
          resolutionCache.set(cacheKey, result);
        } catch (error) {
          console.error('[TicketAutolink] Failed to resolve pasted slug candidate:', error);
          result = { type: 'not_found', matches: [] };
        }
      }
      return { candidate, result };
    })
  );

  if (view.isDestroyed) {
    return;
  }

  // Bail if the document changed underneath us while resolving, rather than risk
  // converting text that's no longer what was actually pasted (same guard philosophy
  // as applyResolution's live-typing re-validation; see Phase 9).
  const pasteEnd = pasteStart + pastedText.length;
  if (view.state.doc.textBetween(pasteStart, pasteEnd) !== pastedText) {
    return;
  }

  let tr = view.state.tr;
  let pickerMatch: { from: number; to: number; matches: SlugMatch[] } | null = null;

  for (let i = resolved.length - 1; i >= 0; i--) {
    const entry = resolved[i];
    if (!entry) continue;
    const { candidate, result } = entry;
    const decision = decideTicketAutolink(result.matches.length);
    if (decision === 'none') {
      continue;
    }
    const from = pasteStart + candidate.from;
    const to = pasteStart + candidate.to;
    if (decision === 'auto-link') {
      const match = result.matches[0];
      if (match) {
        tr = tr.insertText(formatTaskLinkSyntax(match.taskId, match.title), from, to);
      }
    } else {
      // Iterating right-to-left: the last one assigned (lowest `i`) is the leftmost.
      pickerMatch = { from, to, matches: result.matches };
    }
  }

  if (tr.docChanged) {
    const yUndoState = yUndoPluginKey.getState(view.state);
    if (yUndoState?.undoManager) {
      yUndoState.undoManager.stopCapturing();
    }
    view.dispatch(closeHistory(tr.setMeta('ticketAutolink', true)));
  }

  if (pickerMatch && !view.isDestroyed) {
    openAmbiguousPicker(view, editor, pickerMatch.from, pickerMatch.to, pickerMatch.matches);
  }
}

function checkForCandidate(view: EditorView, editor: Editor): void {
  const { $from } = view.state.selection;
  if (!view.state.selection.empty || isInCodeContext(view)) {
    return;
  }

  const prefixes = knownProjectSlugPrefixes;
  if (!prefixes || prefixes.size === 0) {
    return;
  }

  const cursorPos = $from.pos;
  const blockStart = $from.start();
  const textBefore = view.state.doc.textBetween(blockStart, cursorPos);
  const candidates = findTicketSlugCandidates(textBefore, prefixes);
  const candidate = candidates.find((c) => c.to === textBefore.length);
  if (!candidate) {
    return;
  }

  const cacheKey = `${candidate.projectSlugPrefix}:${candidate.raw}`;
  const cached = resolutionCache.get(cacheKey);
  if (cached) {
    applyResolution(view, editor, candidate, cached);
    return;
  }
  if (pendingFetches.has(cacheKey)) {
    return;
  }
  pendingFetches.add(cacheKey);
  void resolveCandidate(view, editor, candidate, cacheKey);
}

export const TicketAutolinkExtension = Extension.create({
  name: 'ticketAutolink',

  // Overrides StarterKit's own undoRedo commands (Tiptap combines addCommands() across
  // extensions by spreading each in list order, so whichever extension is registered
  // last wins for a given command name - see ExtensionManager.commands in @tiptap/core,
  // and this extension must be listed after StarterKit for that reason). Delegates to
  // the exact same prosemirror-history functions, just wrapped to set
  // performingUndoRedo for the view.update() guard in addProseMirrorPlugins below, so
  // this works regardless of whether undo/redo was invoked via keyboard shortcut, a
  // toolbar button, or editor.commands.undo()/redo() directly.
  //
  // CommandManager.commands' method runs `command(...args)(props)` - which is this
  // function - and only *afterwards* calls the real `view.dispatch(tr)` that actually
  // triggers the plugin's view.update() (see @tiptap/core's CommandManager.commands
  // getter: the `dispatch` passed in here just mutates the shared, not-yet-dispatched
  // `tr`). So performingUndoRedo must stay true past this function's return - clearing
  // it in a microtask (rather than a plain `finally`) keeps it set through that
  // following synchronous view.dispatch(tr), while still clearing before anything else
  // meaningful can run.
  addCommands() {
    const withSuppressedRescan = (run: () => boolean): boolean => {
      performingUndoRedo = true;
      const result = run();
      void Promise.resolve().then(() => {
        performingUndoRedo = false;
      });
      return result;
    };
    return {
      undo:
        () =>
        ({ state, dispatch }) =>
          withSuppressedRescan(() => pmUndo(state, dispatch ?? undefined)),
      redo:
        () =>
        ({ state, dispatch }) =>
          withSuppressedRescan(() => pmRedo(state, dispatch ?? undefined)),
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;

    return [
      new Plugin({
        key: ticketAutolinkKey,
        state: {
          init: () => false,
          apply(tr) {
            return !!tr.getMeta(ticketAutolinkKey);
          },
        },
        view() {
          // Kick off (or reuse) the known-prefixes fetch as soon as the editor mounts,
          // so it's ready well before the user types anything candidate-shaped.
          void getKnownProjectSlugPrefixes();

          return {
            update(view, prevState) {
              if (
                !view.state.doc.eq(prevState.doc) &&
                !isUndoRedoTransaction(view) &&
                !performingUndoRedo &&
                !ticketAutolinkKey.getState(view.state)
              ) {
                checkForCandidate(view, editor);
              }
            },
            destroy() {
              destroyActivePicker();
            },
          };
        },
        props: {
          handleKeyDown(_view, event) {
            if (!activePicker) {
              return false;
            }
            if (event.key === 'Escape') {
              destroyActivePicker();
              return true;
            }
            const ref = activePicker.component.ref as TaskSuggestionListRef | undefined;
            return ref?.onKeyDown({ event }) ?? false;
          },
          // Scan the full pasted plain text for ticket-slug candidates (gh#130 Phase 3),
          // not just the one immediately behind the cursor as live typing does - see
          // resolveAndApplyPastedCandidates for why. Falls through (returns false) for
          // anything that isn't a plain-text paste containing a candidate, leaving every
          // other paste path (images, URLs, markdown, etc.) to the editor's own
          // editorProps.handlePaste.
          handlePaste(view, event) {
            if (isInCodeContext(view)) {
              return false;
            }
            const prefixes = knownProjectSlugPrefixes;
            if (!prefixes || prefixes.size === 0) {
              return false;
            }
            const text = event.clipboardData?.getData('text/plain');
            if (!text) {
              return false;
            }
            const candidates = findTicketSlugCandidates(text, prefixes);
            if (candidates.length === 0) {
              return false;
            }

            event.preventDefault();
            const pasteStart = view.state.selection.from;
            view.dispatch(view.state.tr.insertText(text).setMeta(ticketAutolinkKey, true));
            void resolveAndApplyPastedCandidates(view, editor, pasteStart, text, candidates);
            return true;
          },
        },
      }),
    ];
  },
});

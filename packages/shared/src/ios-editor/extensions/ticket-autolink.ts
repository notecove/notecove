/**
 * iOS Ticket Autolink Extension (gh#130 Phase 7)
 *
 * Detects bare "PROJECT-partialId" ticket-slug references typed as plain prose (as
 * opposed to the explicit [[T:id|title]] syntax task-link.ts handles) and resolves them
 * live against real tasks, via Swift's "resolveSlugPrefix" bridge endpoint:
 *   - Exactly one match → auto-convert the typed text to [[T:id|title]] as its own
 *     undo-coalescable transaction (same closeHistory/stopCapturing pattern as
 *     emoji-autoreplace.ts).
 *   - More than one match → open a hand-rolled disambiguation picker (there is no React
 *     host on iOS, unlike desktop's TicketAutolink.ts, which uses ReactRenderer +
 *     TaskSuggestionList) pre-filled with every match, scoped to the project typed.
 *   - No match → leave the text alone.
 *
 * Detection runs on every transaction that changes the document, via the plugin's
 * `view.update` lifecycle (not `handleTextInput`, since - unlike emoji-autoreplace's
 * single-space delimiter - there is no natural trigger keystroke: a candidate must be
 * re-checked after every character once 3+ base32 chars follow the hyphen).
 *
 * Async resolution is cached by the exact candidate string (Phase 0's `raw`), so an
 * already-growing partial id naturally produces a new cache key per keystroke, without
 * needing a time-based debounce.
 *
 * Differences from desktop's TicketAutolink.ts, all deliberate simplifications for the
 * iOS platform (see gh#130 Phase 7 plan notes):
 *   - No paste handling: iOS's native paste path doesn't go through handlePaste the same
 *     way, and the issue's scope for this phase covers typing only.
 *   - No live project-list cache invalidation: the known-prefix set is fetched once per
 *     WKWebView process lifetime rather than kept live via create/delete/restore/purge
 *     events (there is no such event bridge on iOS). A project created mid-session won't
 *     be recognized until the app restarts - an accepted platform limitation.
 *
 * Undo/redo (gh#130 Phase 8): this extension serves two different hosts with different
 * undo mechanisms, exactly like desktop's TicketAutolink.ts serves both its Yjs-bound
 * main editor and its Yjs-less CommentEditor.tsx. Tiptap's extension-ordering does NOT
 * decide which extension's addCommands() wins a name collision the way list position
 * might suggest: @tiptap/core's ExtensionManager sorts extensions by a `priority` field
 * (default 100) before reducing their addCommands() together, and @tiptap/extension-
 * collaboration's Collaboration extension sets `priority: 1000` on itself - so
 * Collaboration is always processed first in that reduce, and this (default-priority)
 * extension's own `undo`/`redo` always ends up as the active implementation, in BOTH
 * hosts, regardless of where it sits in the extensions array. So addCommands() below
 * can't just delegate to prosemirror-history unconditionally - doing so would silently
 * break real undo/redo in the Yjs-bound main editor (editor.ts), since prosemirror-
 * history's plugin isn't even installed there (StarterKit is configured with
 * `undoRedo: false`). Instead it detects which mechanism is actually live at call time
 * via yUndoPluginKey.getState(state) (present only when Collaboration's yUndoPlugin is
 * installed) and delegates to the matching implementation - mirroring Collaboration's
 * own undo/redo bodies when Yjs is live, or prosemirror-history's when it isn't - while
 * still flagging performingUndoRedo either way for the view.update() guard below.
 */

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { closeHistory, undo as pmUndo, redo as pmRedo } from '@tiptap/pm/history';
import { yUndoPluginKey, ySyncPluginKey, undo as yUndo, redo as yRedo } from '@tiptap/y-tiptap';
import {
  findTicketSlugCandidates,
  decideTicketAutolink,
  type TicketSlugCandidate,
} from '../../utils/ticket-autolink.js';
import type { SlugMatch, SlugResolutionResult } from '../../utils/task-slug.js';
import { formatTaskLinkSyntax } from '../../utils/task-link-patterns.js';
import { swiftRequest } from '../swift-bridge.js';
import { escapeHtml } from '../utils.js';

// Resolution results, cached forever by `${projectSlugPrefix}:${raw}` so an
// already-resolved candidate string is never re-fetched even if revisited.
const resolutionCache = new Map<string, SlugResolutionResult>();
const pendingFetches = new Set<string>();

// Known project slug prefixes, fetched lazily once per WKWebView process and reused by
// every editor instance - see the file header for why this is not kept live.
let knownProjectSlugPrefixes: Set<string> | null = null;
let projectPrefixesFetchPromise: Promise<Set<string>> | null = null;

async function getKnownProjectSlugPrefixes(): Promise<Set<string>> {
  if (knownProjectSlugPrefixes) {
    return knownProjectSlugPrefixes;
  }
  if (!projectPrefixesFetchPromise) {
    projectPrefixesFetchPromise = swiftRequest<string[]>('getKnownProjectSlugPrefixes', {})
      .then((prefixes) => {
        const result = new Set(prefixes.map((prefix) => prefix.toLowerCase()));
        knownProjectSlugPrefixes = result;
        return result;
      })
      .catch((error: unknown) => {
        console.error('[iOSTicketAutolink] Failed to fetch known project slug prefixes:', error);
        projectPrefixesFetchPromise = null;
        return new Set<string>();
      });
  }
  return projectPrefixesFetchPromise;
}

/** Currently-open disambiguation picker, if any. Only one candidate can be live at a time. */
let activePicker: {
  popup: HTMLElement;
  items: SlugMatch[];
  selectedIndex: number;
  onSelect: (match: SlugMatch) => void;
} | null = null;

function destroyActivePicker(): void {
  if (activePicker) {
    activePicker.popup.remove();
    activePicker = null;
  }
}

/**
 * True while the disambiguation picker is open. A host editor whose own view-level
 * `editorProps.handleKeyDown` treats Escape as "cancel/close the whole editor" must check
 * this and back off, since ProseMirror checks the view's own direct props before any
 * plugin's.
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
  performingUndoRedo = false;
  destroyActivePicker();
}

function selectPickerItem(index: number): void {
  if (!activePicker) return;
  const match = activePicker.items[index];
  if (!match) return;
  activePicker.onSelect(match);
}

function renderPickerItems(): void {
  if (!activePicker) return;
  const { popup, items, selectedIndex } = activePicker;

  popup.innerHTML = items
    .map((match, index) => {
      const isSelected = index === selectedIndex;
      const bgColor = isSelected ? 'rgba(0, 122, 255, 0.1)' : 'transparent';
      return `
        <div class="ticket-autolink-picker-item" data-index="${index}" style="
          padding: 10px 16px;
          cursor: pointer;
          background: ${bgColor};
          border-bottom: 1px solid var(--border-color, #e0e0e0);
        ">
          <div style="font-weight: 500; font-size: 15px; color: var(--text-color);">
            <span style="font-family: monospace; font-size: 12px; color: var(--placeholder-color, #999); margin-right: 6px;">${escapeHtml(match.slug.short)}</span>
            ${escapeHtml(match.title)}
          </div>
        </div>
      `;
    })
    .join('');

  popup.querySelectorAll('.ticket-autolink-picker-item').forEach((el) => {
    let touchHandled = false;
    el.addEventListener('touchend', (e) => {
      e.preventDefault();
      touchHandled = true;
      const index = parseInt((e.currentTarget as HTMLElement).dataset.index ?? '0', 10);
      selectPickerItem(index);
    });
    el.addEventListener('click', (e) => {
      if (touchHandled) {
        touchHandled = false;
        return;
      }
      const index = parseInt((e.currentTarget as HTMLElement).dataset.index ?? '0', 10);
      selectPickerItem(index);
    });
  });
}

function positionPicker(popup: HTMLElement, clientRect: () => DOMRect | null): void {
  const rect = clientRect();
  if (!rect) return;

  popup.style.left = `${rect.left}px`;
  popup.style.top = `${rect.bottom + 4}px`;

  const popupRect = popup.getBoundingClientRect();
  if (popupRect.right > window.innerWidth) {
    popup.style.left = `${window.innerWidth - popupRect.width - 8}px`;
  }
  if (popupRect.bottom > window.innerHeight) {
    popup.style.top = `${rect.top - popupRect.height - 4}px`;
  }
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

  // Without this second boundary, rapid keystrokes typed immediately after the conversion
  // (e.g. the rest of a longer slug the user was still typing when an earlier, shorter
  // prefix of it already resolved uniquely) can be merged by the undo manager into the
  // same capture group as this transaction, making a single Undo revert more than just
  // the auto-link conversion.
  if (yUndoState?.undoManager) {
    yUndoState.undoManager.stopCapturing();
  }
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

/**
 * Yjs-independent counterpart to isUndoRedoTransaction, for hosts with no Collaboration
 * extension (the comment composer). Set true for the duration of this extension's own
 * undo/redo commands below, so the same re-detection the scanner would otherwise perform
 * on the restored bare text is suppressed there too.
 */
let performingUndoRedo = false;

/** True if the cursor sits inside an inline-code span or a code block. */
function isInCodeContext(view: EditorView): boolean {
  const { $from } = view.state.selection;
  if ($from.parent.type.name === 'codeBlock') {
    return true;
  }
  return $from.marks().some((mark) => mark.type.name === 'code');
}

function openAmbiguousPicker(
  view: EditorView,
  from: number,
  to: number,
  matches: SlugMatch[]
): void {
  destroyActivePicker();

  const popup = document.createElement('div');
  popup.className = 'ticket-autolink-picker';
  popup.style.cssText = `
    position: absolute;
    z-index: 1000;
    background: var(--bg-color, #fff);
    border: 1px solid var(--border-color, #e0e0e0);
    border-radius: 8px;
    box-shadow: 0 4px 12px rgba(0,0,0,0.15);
    max-height: 300px;
    overflow-y: auto;
    min-width: 250px;
    max-width: 350px;
    -webkit-user-select: none;
    user-select: none;
  `;
  // Prevent taps on the popup from blurring the editor.
  popup.addEventListener('mousedown', (e) => e.preventDefault());
  document.body.appendChild(popup);

  activePicker = {
    popup,
    items: matches,
    selectedIndex: 0,
    onSelect: (match) => {
      if (view.isDestroyed) return;
      applyAutoLink(view, from, to, { taskId: match.taskId, title: match.title });
      destroyActivePicker();
      view.focus();
    },
  };

  renderPickerItems();
  try {
    positionPicker(popup, clientRectAt(view, to));
  } catch (error) {
    // Positioning failure (e.g. the view has no DOM layout yet) shouldn't discard an
    // already-rendered picker - fall back to wherever the browser placed the unstyled
    // absolute-positioned element rather than losing the picker entirely.
    console.error('[iOSTicketAutolink] Failed to position disambiguation picker:', error);
  }
}

async function resolveCandidate(
  view: EditorView,
  candidate: TicketSlugCandidate,
  cacheKey: string
): Promise<void> {
  try {
    const result = await swiftRequest<SlugResolutionResult>('resolveSlugPrefix', {
      projectSlugPrefix: candidate.projectSlugPrefix,
      partialId: candidate.partialId,
    });
    resolutionCache.set(cacheKey, result);
    applyResolution(view, candidate, result);
  } catch (error) {
    console.error('[iOSTicketAutolink] Failed to resolve slug candidate:', error);
  } finally {
    pendingFetches.delete(cacheKey);
  }
}

function applyResolution(
  view: EditorView,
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
    openAmbiguousPicker(view, from, to, result.matches);
  }
}

function checkForCandidate(view: EditorView): void {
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
    applyResolution(view, candidate, cached);
    return;
  }
  if (pendingFetches.has(cacheKey)) {
    return;
  }
  pendingFetches.add(cacheKey);
  void resolveCandidate(view, candidate, cacheKey);
}

export const iOSTicketAutolink = Extension.create({
  name: 'ticketAutolink',

  // This extension's own undo/redo always becomes the active implementation in both
  // hosts (see the file header for why extension list order doesn't control this). It
  // detects which mechanism is actually live via yUndoPluginKey.getState(state) and
  // mirrors the matching implementation's exact body (Collaboration's for Yjs, as
  // imported from @tiptap/y-tiptap; prosemirror-history's otherwise).
  //
  // performingUndoRedo is set only around an actual execution (dispatch truthy), never
  // around a capability probe (dispatch undefined, as `editor.can().undo()` passes) -
  // callers such as this extension's own reportState() call can().undo()/redo() after
  // every keystroke, and a probe must stay side-effect-free or it would spuriously
  // suppress the next keystroke's scan before the microtask that clears the flag runs.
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
        ({ tr, state, dispatch }) => {
          const yUndoState = yUndoPluginKey.getState(state) as
            { undoManager: { undoStack: unknown[] } } | undefined;
          if (yUndoState) {
            tr.setMeta('preventDispatch', true);
            if (yUndoState.undoManager.undoStack.length === 0) {
              return false;
            }
            if (!dispatch) {
              return true;
            }
            return withSuppressedRescan(() => yUndo(state));
          }
          if (!dispatch) {
            return pmUndo(state, undefined);
          }
          return withSuppressedRescan(() => pmUndo(state, dispatch));
        },
      redo:
        () =>
        ({ tr, state, dispatch }) => {
          const yUndoState = yUndoPluginKey.getState(state) as
            { undoManager: { redoStack: unknown[] } } | undefined;
          if (yUndoState) {
            tr.setMeta('preventDispatch', true);
            if (yUndoState.undoManager.redoStack.length === 0) {
              return false;
            }
            if (!dispatch) {
              return true;
            }
            return withSuppressedRescan(() => yRedo(state));
          }
          if (!dispatch) {
            return pmRedo(state, undefined);
          }
          return withSuppressedRescan(() => pmRedo(state, dispatch));
        },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('ticketAutolink'),
        view() {
          // Kick off (or reuse) the known-prefixes fetch as soon as the editor mounts, so
          // it's ready well before the user types anything candidate-shaped.
          void getKnownProjectSlugPrefixes();

          return {
            update(view, prevState) {
              if (
                !view.state.doc.eq(prevState.doc) &&
                !isUndoRedoTransaction(view) &&
                !performingUndoRedo
              ) {
                checkForCandidate(view);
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
            if (event.key === 'ArrowDown') {
              activePicker.selectedIndex = Math.min(
                activePicker.selectedIndex + 1,
                activePicker.items.length - 1
              );
              renderPickerItems();
              return true;
            }
            if (event.key === 'ArrowUp') {
              activePicker.selectedIndex = Math.max(activePicker.selectedIndex - 1, 0);
              renderPickerItems();
              return true;
            }
            if (event.key === 'Enter') {
              selectPickerItem(activePicker.selectedIndex);
              return true;
            }
            return false;
          },
        },
      }),
    ];
  },
});

/**
 * CitekeyDecoration TipTap Extension
 *
 * Finds `@citekey` patterns in document text, looks up matching references in the DB,
 * and overlays a styled decoration showing "Author (Year)" — preserving the raw
 * `@citekey` text in the underlying document for Pandoc-compatible export.
 *
 * Pattern:
 * - Scans all text nodes for /@([a-zA-Z][a-zA-Z0-9_:-]*)/g
 * - For each match, does an async DB lookup (getByCitekey) if not yet cached
 * - When the lookup completes, dispatches a forceDecoration meta transaction to re-render
 * - Known references get a widget span + hidden inline decoration
 * - Unknown citekeys are left unstyled
 */

import { Extension } from '@tiptap/react';
import { ReactRenderer } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { createFloatingPopup, type FloatingPopup } from './utils/floating-popup';
import { CitekeyHoverCard, type CitekeyHoverCardData } from '../CitekeyHoverCard';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface CitekeyDisplayData {
  title: string;
  authors: string[];
  year: number | null;
}

interface CitekeyFullData extends CitekeyDisplayData {
  displayText: string;
  abstract: string;
  doi: string;
  journal: string;
  url: string;
}

// ─── Module-level cache (session lifetime) ────────────────────────────────────

/**
 * Cache keyed by citekey → display data.
 * `null` means the citekey was looked up and is NOT a known reference.
 * Absent key means the lookup hasn't been attempted yet.
 */
const citekeyCache = new Map<string, CitekeyFullData | null>();

/** Citekeys whose lookup is currently in flight. */
const pendingFetches = new Set<string>();

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Format a citekey's reference data into the short citation display text.
 * Returns "Family (Year)", "Family et al. (Year)", or falls back to title.
 * Exported for unit testing.
 */
export function formatCitekeyDisplay(data: CitekeyDisplayData): string {
  const first = data.authors[0];
  if (!first) return data.title || 'Reference';
  const words = first.trim().split(/\s+/);
  const family = words[words.length - 1] ?? first;
  const suffix = data.authors.length > 1 ? ' et al.' : '';
  return `${family}${suffix}${data.year != null ? ` (${data.year})` : ''}`;
}

/**
 * Invalidate the cache entry for a given citekey.
 * Call this when a reference is created, updated, or deleted.
 */
export function invalidateCitekeyCache(citekey: string): void {
  citekeyCache.delete(citekey);
}

/**
 * Clear the entire citekey cache.
 * Call this when the active SD changes.
 */
export function clearCitekeyCache(): void {
  citekeyCache.clear();
}

// ─── Async lookup ─────────────────────────────────────────────────────────────

async function fetchCitekeyData(citekey: string, view: EditorView | null): Promise<void> {
  if (pendingFetches.has(citekey) || citekeyCache.has(citekey)) return;
  pendingFetches.add(citekey);

  try {
    const sdId = await window.electronAPI.sd.getActive();
    if (!sdId) {
      citekeyCache.set(citekey, null);
      return;
    }

    const ref = await window.electronAPI.reference.getByCitekey(sdId, citekey);
    if (ref && !ref.deleted) {
      const authors = JSON.parse(ref.authorsJson || '[]') as string[];
      const data: CitekeyFullData = {
        title: ref.title,
        authors,
        year: ref.year,
        abstract: ref.abstract,
        doi: ref.doi,
        journal: ref.journal,
        url: ref.url,
        displayText: '',
      };
      data.displayText = formatCitekeyDisplay(data);
      citekeyCache.set(citekey, data);
    } else {
      citekeyCache.set(citekey, null);
    }
  } catch {
    citekeyCache.set(citekey, null);
  } finally {
    pendingFetches.delete(citekey);
    // Trigger re-render so the newly fetched data is applied
    if (view) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tr = (view.state as any).tr;
      tr.setMeta('forceCitekeyDecoration', true);
      view.dispatch(tr);
    }
  }
}

// ─── Decoration builder ───────────────────────────────────────────────────────

const CITEKEY_REGEX = /@([a-zA-Z][a-zA-Z0-9_:-]*)/g;

function buildDecorations(doc: PMNode, view: EditorView | null): DecorationSet {
  const decos: Decoration[] = [];
  const re = new RegExp(CITEKEY_REGEX.source, CITEKEY_REGEX.flags);

  doc.nodesBetween(0, doc.content.size, (node, pos) => {
    if (!node.isText || !node.text) return;

    let m: RegExpExecArray | null;
    while ((m = re.exec(node.text)) !== null) {
      const citekey = m[1]!;
      const from = pos + m.index;
      const to = from + m[0].length;

      if (!citekeyCache.has(citekey)) {
        // Kick off async lookup; show raw text in the meantime
        void fetchCitekeyData(citekey, view);
        continue;
      }

      const data = citekeyCache.get(citekey);
      if (!data) continue; // known-not-found — no decoration

      const displayText = data.displayText;
      const capturedKey = citekey;

      // Widget with formatted citation, placed just after the raw text
      decos.push(
        Decoration.widget(
          to,
          () => {
            const span = document.createElement('span');
            span.className = 'citekey-decoration';
            span.dataset['citekey'] = capturedKey;
            span.textContent = displayText;
            return span;
          },
          { side: -1 }
        )
      );

      // Hide the raw `@citekey` text (font-size:0 preserves cursor positions)
      decos.push(Decoration.inline(from, to, { class: 'citekey-hidden' }));
    }
  });

  return DecorationSet.create(doc, decos);
}

// ─── Extension ────────────────────────────────────────────────────────────────

const pluginKey = new PluginKey<DecorationSet>('citekeyDecoration');

export const CitekeyDecoration = Extension.create({
  name: 'citekeyDecoration',

  addProseMirrorPlugins() {
    const tiptapEditor = this.editor;
    let editorView: EditorView | null = null;

    // ── Hover card state ──────────────────────────────────────────────────────
    let hoverPopup: FloatingPopup | undefined;
    let hoverComponent: ReactRenderer | undefined;
    let hideTimer: ReturnType<typeof setTimeout> | undefined;

    const cancelHide = (): void => {
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = undefined;
      }
    };

    const destroyHoverCard = (): void => {
      cancelHide();
      if (hoverComponent) {
        hoverComponent.element.removeEventListener('mouseenter', cancelHide);
        hoverComponent.element.removeEventListener('mouseleave', scheduleHide);
      }
      hoverPopup?.destroy();
      hoverComponent?.destroy();
      hoverPopup = undefined;
      hoverComponent = undefined;
    };

    const showHoverCard = (target: HTMLElement, data: CitekeyHoverCardData): void => {
      cancelHide();
      // If already showing for this citekey, keep it
      if (hoverPopup && hoverComponent) return;

      destroyHoverCard();

      hoverComponent = new ReactRenderer(CitekeyHoverCard, {
        props: { data },
        editor: tiptapEditor,
      });

      // Keep card alive while the mouse is over it
      hoverComponent.element.addEventListener('mouseenter', cancelHide);
      hoverComponent.element.addEventListener('mouseleave', scheduleHide);

      hoverPopup = createFloatingPopup({
        getReferenceClientRect: () => target.getBoundingClientRect(),
        content: hoverComponent.element,
        placement: 'bottom-start',
        offsetDistance: 6,
        onClickOutside: destroyHoverCard,
      });
    };

    const scheduleHide = (): void => {
      hideTimer = setTimeout(() => {
        destroyHoverCard();
      }, 200);
    };

    return [
      new Plugin({
        key: pluginKey,

        state: {
          init(_, { doc }) {
            return buildDecorations(doc, null);
          },
          apply(tr, oldState) {
            if (tr.getMeta('forceCitekeyDecoration')) {
              return buildDecorations(tr.doc, editorView);
            }
            if (!tr.docChanged) {
              return oldState;
            }
            return buildDecorations(tr.doc, editorView);
          },
        },

        view(view) {
          editorView = view;
          return {
            destroy() {
              destroyHoverCard();
              editorView = null;
            },
          };
        },

        props: {
          decorations(state) {
            return pluginKey.getState(state);
          },

          handleDOMEvents: {
            mouseover(_view, event) {
              const target = (event.target as HTMLElement | null)?.closest(
                '.citekey-decoration'
              ) as HTMLElement | null;
              if (!target) return false;

              const citekey = target.dataset['citekey'];
              if (!citekey) return false;

              const data = citekeyCache.get(citekey);
              if (!data) return false;

              showHoverCard(target, {
                citekey,
                title: data.title,
                authors: data.authors,
                year: data.year,
                journal: data.journal,
                abstract: data.abstract,
                doi: data.doi,
                url: data.url,
              });

              return false; // Don't consume the event
            },

            mouseout(_view, event) {
              const target = (event.target as HTMLElement | null)?.closest(
                '.citekey-decoration'
              ) as HTMLElement | null;
              if (!target) return false;

              scheduleHide();
              return false;
            },
          },
        },
      }),
    ];
  },
});

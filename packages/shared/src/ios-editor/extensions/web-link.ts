/**
 * iOS WebLink Extension
 *
 * Extends TipTap's Link with displayMode attribute for chip/unfurl/link display.
 * Creates decorations to hide links and render chips.
 * Fetches metadata (title, favicon) from Swift for chip display.
 */

import { Mark as ProseMirrorMark, Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import Link from '@tiptap/extension-link';
import { postToSwift } from '../swift-bridge.js';
import { generateRequestId } from '../utils.js';
import { isValidWebUrl, isAllowedAppSchemeUrl } from '../../utils/web-link-utils.js';

// Store editor reference for handling metadata responses
let editorInstance: any = null;

/**
 * Set the editor instance for handling chip metadata responses
 */
export function setWebLinkEditor(editor: any): void {
  editorInstance = editor;
}

/**
 * Link Context Detection Utilities
 */
type LinkContext = 'heading' | 'list' | 'blockquote' | 'paragraph' | 'code' | 'table' | 'other';

/**
 * Global link display preference for iOS.
 * Defaults to 'unfurl' - single links in paragraphs unfurl, others chip.
 */
export type LinkDisplayPreference = 'unfurl' | 'chip' | 'link' | 'none';
let iosLinkDisplayPreference: LinkDisplayPreference = 'unfurl';

export function getIOSLinkDisplayPreference(): LinkDisplayPreference {
  return iosLinkDisplayPreference;
}

export function setIOSLinkDisplayPreference(pref: LinkDisplayPreference): void {
  iosLinkDisplayPreference = pref;
}

/**
 * Detect the block context for a link at a given position
 */
function detectLinkContext(state: EditorState, pos: number): LinkContext {
  const $pos = state.doc.resolve(pos);

  // Walk up the node tree to find the parent block type
  for (let depth = $pos.depth; depth >= 0; depth--) {
    const node = $pos.node(depth);
    const nodeName = node.type.name;

    switch (nodeName) {
      case 'heading':
        return 'heading';
      case 'listItem':
      case 'taskItem':
      case 'bulletList':
      case 'orderedList':
      case 'taskList':
        return 'list';
      case 'blockquote':
        return 'blockquote';
      case 'codeBlock':
        return 'code';
      case 'table':
      case 'tableRow':
      case 'tableCell':
      case 'tableHeader':
        return 'table';
      case 'paragraph':
        // Continue searching - might be inside a list or blockquote
        continue;
      default:
        // Continue searching
        continue;
    }
  }

  // If we found a paragraph without special parent, it's a standalone paragraph
  for (let depth = $pos.depth; depth >= 0; depth--) {
    const node = $pos.node(depth);
    if (node.type.name === 'paragraph') {
      return 'paragraph';
    }
  }

  return 'other';
}

/**
 * Count the number of web links in the same paragraph as the given position
 */
function countLinksInParagraph(state: EditorState, pos: number): number {
  const $pos = state.doc.resolve(pos);

  // Find the paragraph node containing this position
  let paragraphNode = null;

  for (let depth = $pos.depth; depth >= 0; depth--) {
    const node = $pos.node(depth);
    if (node.type.name === 'paragraph') {
      paragraphNode = node;
      break;
    }
  }

  if (!paragraphNode) {
    return 0;
  }

  // Count links in the paragraph
  let linkCount = 0;
  const seenHrefs = new Set<string>();

  paragraphNode.descendants((node) => {
    if (node.isText) {
      const linkMark = node.marks.find((m) => m.type.name === 'link');
      if (linkMark) {
        const href = linkMark.attrs['href'] as string;
        if (!seenHrefs.has(href)) {
          seenHrefs.add(href);
          linkCount++;
        }
      }
    }
    return true;
  });

  return linkCount;
}

type WebLinkDisplayMode = 'auto' | 'chip' | 'unfurl' | 'link';

// Caches for chip metadata
const chipMetadataCache = new Map<string, { title?: string; favicon?: string }>();
const pendingChipFetches = new Set<string>();
const chipPluginKey = new PluginKey<DecorationSet>('iOSWebLinkChips');

// Track pending chip metadata requests
const pendingChipMetadataRequests = new Map<string, { url: string }>();

/**
 * Extract domain from URL for display
 */
function extractDomain(url: string): string {
  try {
    const urlObj = new URL(url);
    return urlObj.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/**
 * Request chip metadata (title + favicon) from Swift
 */
function requestChipMetadata(url: string): void {
  // Skip if already fetching or cached
  if (pendingChipFetches.has(url) || chipMetadataCache.has(url)) {
    return;
  }

  pendingChipFetches.add(url);
  const requestId = generateRequestId();
  pendingChipMetadataRequests.set(requestId, { url });
  postToSwift('fetchChipMetadata', { url, requestId });
}

/**
 * Handle chip metadata response from Swift
 */
export function handleChipMetadataResponse(
  requestId: string,
  data: { title?: string; favicon?: string } | null
): void {
  const request = pendingChipMetadataRequests.get(requestId);
  if (!request) return;

  pendingChipMetadataRequests.delete(requestId);
  pendingChipFetches.delete(request.url);

  // Cache the result
  chipMetadataCache.set(request.url, data ?? {});

  // Refresh decorations to update chip display
  if (editorInstance) {
    const tr = editorInstance.state.tr.setMeta(chipPluginKey, { refresh: true });
    editorInstance.view.dispatch(tr);
  }
}

/**
 * Create a chip element for a link
 */
function createLinkChip(href: string): HTMLElement {
  const domain = extractDomain(href);
  const cached = chipMetadataCache.get(href);
  const displayTitle = cached?.title || domain;
  const favicon = cached?.favicon;

  const chip = document.createElement('span');
  chip.className = 'link-chip';
  chip.setAttribute('data-url', href);
  chip.setAttribute('title', href);

  // Favicon or default icon
  if (favicon) {
    const img = document.createElement('img');
    img.src = favicon;
    img.alt = '';
    img.className = 'link-chip-favicon';
    chip.appendChild(img);
  } else {
    // Link icon SVG
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('class', 'link-chip-icon');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '2');

    const path1 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path1.setAttribute('d', 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71');
    const path2 = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path2.setAttribute('d', 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71');

    icon.appendChild(path1);
    icon.appendChild(path2);
    chip.appendChild(icon);
  }

  // Title text
  const title = document.createElement('span');
  title.className = 'link-chip-title';
  title.textContent = displayTitle;
  chip.appendChild(title);

  return chip;
}

/**
 * Find all links and create decorations for chips and hidden unfurl links
 */
function findLinkDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];

  doc.descendants((node, pos) => {
    if (!node.isText) return true;

    // Find link mark
    const linkMark = node.marks.find((m) => m.type.name === 'link');
    if (!linkMark) return true;

    const href = linkMark.attrs['href'] as string;
    const displayMode = (linkMark.attrs['displayMode'] as WebLinkDisplayMode) ?? 'auto';
    const nodeEnd = pos + node.nodeSize;

    // Handle chip mode - hide text and show chip widget
    if (displayMode === 'chip') {
      // Chips render broken in headings — skip decoration, render as plain link
      const $pos = doc.resolve(pos);
      let inHeading = false;
      for (let depth = $pos.depth; depth >= 0; depth--) {
        if ($pos.node(depth).type.name === 'heading') {
          inHeading = true;
          break;
        }
      }
      if (inHeading) {
        return true;
      }

      // Hide the link text.
      // The 4th arg (spec) must mirror the class so DecorationSet.find() can filter by spec.class.
      decorations.push(
        Decoration.inline(pos, nodeEnd, { class: 'web-link-hidden' }, { class: 'web-link-hidden' })
      );

      // Add chip widget with side: -1 so the widget appears BEFORE the cursor at nodeEnd,
      // meaning the cursor lands after the chip (not inside it).
      decorations.push(Decoration.widget(nodeEnd, () => createLinkChip(href), { side: -1 }));

      // Trigger metadata fetch if not cached
      if (!chipMetadataCache.has(href)) {
        requestChipMetadata(href);
      }
    }

    // Handle unfurl mode - hide the link text (unfurl block renders separately)
    if (displayMode === 'unfurl') {
      // The 4th arg (spec) must mirror the class so DecorationSet.find() can filter by spec.class.
      decorations.push(
        Decoration.inline(pos, nodeEnd, { class: 'web-link-hidden' }, { class: 'web-link-hidden' })
      );
    }

    return true;
  });

  return DecorationSet.create(doc, decorations);
}

// ---------------------------------------------------------------------------
// Arrow key navigation helpers
// These find chip decorations by filtering on spec.class (the 4th arg to
// Decoration.inline), NOT on attrs (the 3rd arg).
// ---------------------------------------------------------------------------

function isPositionInChipLink(
  state: EditorState,
  pos: number
): { from: number; to: number } | null {
  const decoSet = chipPluginKey.getState(state);
  if (!decoSet) return null;

  const $pos = state.doc.resolve(pos);
  const parentStart = $pos.start();
  const parentEnd = $pos.end();

  const decorations = decoSet.find(
    parentStart,
    parentEnd,
    (spec: Record<string, unknown>) => spec['class'] === 'web-link-hidden'
  );

  for (const deco of decorations) {
    // Strictly inside: pos must be > from AND < to.
    // deco.to is the position after the chip — using < (not <=) prevents
    // the ArrowRight fallback from silently intercepting the event there.
    if (pos > deco.from && pos < deco.to) {
      return { from: deco.from, to: deco.to };
    }
  }
  return null;
}

function findChipLinkEndingAt(
  state: EditorState,
  pos: number
): { from: number; to: number } | null {
  const decoSet = chipPluginKey.getState(state);
  if (!decoSet) return null;

  const $pos = state.doc.resolve(pos);
  const parentStart = $pos.start();
  const parentEnd = $pos.end();

  const decorations = decoSet.find(
    parentStart,
    parentEnd,
    (spec: Record<string, unknown>) => spec['class'] === 'web-link-hidden'
  );

  for (const deco of decorations) {
    if (deco.to === pos) {
      return { from: deco.from, to: deco.to };
    }
  }
  return null;
}

function findChipLinkStartingAt(
  state: EditorState,
  pos: number
): { from: number; to: number } | null {
  const decoSet = chipPluginKey.getState(state);
  if (!decoSet) return null;

  const $pos = state.doc.resolve(pos);
  const parentStart = $pos.start();
  const parentEnd = $pos.end();

  const decorations = decoSet.find(
    parentStart,
    parentEnd,
    (spec: Record<string, unknown>) => spec['class'] === 'web-link-hidden'
  );

  for (const deco of decorations) {
    if (deco.from === pos) {
      return { from: deco.from, to: deco.to };
    }
  }
  return null;
}

/**
 * iOS WebLink Extension
 */
export const iOSWebLink = Link.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      displayMode: {
        default: 'auto' as WebLinkDisplayMode,
        parseHTML: (element: HTMLElement) =>
          (element.getAttribute('data-display-mode') as WebLinkDisplayMode | null) ?? 'auto',
        renderHTML: (attributes: { displayMode?: WebLinkDisplayMode }) => {
          if (!attributes.displayMode || attributes.displayMode === 'auto') {
            return {};
          }
          return { 'data-display-mode': attributes.displayMode };
        },
      },
    };
  },

  addOptions() {
    return {
      protocols: [] as string[],
      defaultProtocol: 'https',
      enableClickSelection: true,
      validate: () => true,
      isAllowedUri: () => true,
      shouldAutoLink: (url: string) => {
        // Only auto-link URLs with an explicit scheme — bare domains (e.g. notecove.io)
        // must not be linkified automatically.
        return (
          url.startsWith('http://') || url.startsWith('https://') || isAllowedAppSchemeUrl(url)
        );
      },
      openOnClick: false,
      autolink: true, // Automatically convert URLs to links on typing
      linkOnPaste: true, // Automatically convert pasted URLs to links
      HTMLAttributes: {
        class: 'web-link',
        rel: 'noopener noreferrer',
      },
    };
  },

  addKeyboardShortcuts() {
    return {
      ArrowLeft: () => {
        const { state, view } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;
        const pos = selection.from;

        // If cursor is right after a chip, jump to before it
        const endingLink = findChipLinkEndingAt(state, pos);
        if (endingLink) {
          view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, endingLink.from)));
          return true;
        }

        // If cursor is inside a chip (hidden text), jump to before it
        const insideLink = isPositionInChipLink(state, pos);
        if (insideLink) {
          view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, insideLink.from)));
          return true;
        }

        return false;
      },

      ArrowRight: () => {
        const { state, view } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;
        const pos = selection.from;

        // If cursor is right before a chip, jump to after it
        const startingLink = findChipLinkStartingAt(state, pos);
        if (startingLink) {
          view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, startingLink.to)));
          return true;
        }

        // If cursor is inside a chip (hidden text), jump to after it
        const insideLink = isPositionInChipLink(state, pos);
        if (insideLink) {
          view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, insideLink.to)));
          return true;
        }

        return false;
      },
    };
  },

  addProseMirrorPlugins() {
    const parentPlugins = this.parent?.() ?? [];

    // Plugin to render chips and hide unfurl links
    const chipDecorationPlugin = new Plugin({
      key: chipPluginKey,
      state: {
        init(_, state) {
          return findLinkDecorations(state.doc);
        },
        apply(tr, oldDecorations, _oldState, newState) {
          // Check for refresh meta
          const meta = tr.getMeta(chipPluginKey) as { refresh?: boolean } | undefined;
          if (meta?.refresh) {
            return findLinkDecorations(newState.doc);
          }
          if (tr.docChanged) {
            return findLinkDecorations(newState.doc);
          }
          return oldDecorations;
        },
      },
      props: {
        decorations(state) {
          return this.getState(state);
        },
        handleClick(_view, _pos, event) {
          // Handle chip clicks - open URL
          const target = event.target as HTMLElement;
          const chip = target.closest('.link-chip');
          if (chip) {
            const url = chip.getAttribute('data-url');
            if (url) {
              postToSwift('openUrl', { url });
            }
            return true;
          }
          return false;
        },
      },
    });

    // Setup long-press handler for link conversion menu
    let longPressTimer: ReturnType<typeof setTimeout> | null = null;
    let longPressTarget: HTMLElement | null = null;
    let linkMenuElement: HTMLElement | null = null;

    // Create and show the link menu
    const showLinkMenu = (
      x: number,
      y: number,
      from: number,
      to: number,
      url: string,
      currentMode: string,
      canUnfurl: boolean
    ) => {
      // Remove existing menu if any
      if (linkMenuElement) {
        linkMenuElement.remove();
        linkMenuElement = null;
      }

      const menu = document.createElement('div');
      menu.className = 'link-conversion-menu';
      menu.style.cssText = `
        position: fixed;
        left: ${x}px;
        top: ${y}px;
        background: var(--background-color, #fff);
        border: 1px solid var(--border-color, #ccc);
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        z-index: 10000;
        overflow: hidden;
        min-width: 160px;
      `;

      const createItem = (
        label: string,
        icon: string,
        mode: 'chip' | 'unfurl' | 'link',
        disabled = false
      ) => {
        const item = document.createElement('button');
        item.className = 'link-menu-item';
        item.disabled = disabled;
        item.style.cssText = `
          display: flex;
          align-items: center;
          gap: 8px;
          width: 100%;
          padding: 12px 16px;
          border: none;
          background: ${currentMode === mode ? 'var(--selection-color, #e6f2ff)' : 'transparent'};
          text-align: left;
          font-size: 16px;
          cursor: pointer;
          opacity: ${disabled ? '0.5' : '1'};
        `;
        item.innerHTML = `<span style="font-size: 20px;">${icon}</span><span>${label}</span>`;
        if (!disabled) {
          item.onclick = () => {
            menu.remove();
            linkMenuElement = null;
            // Call convertLinkDisplayMode on the editor
            if (editorInstance && typeof editorInstance.convertLinkDisplayMode === 'function') {
              editorInstance.convertLinkDisplayMode(from, to, url, mode);
            }
          };
        }
        return item;
      };

      menu.appendChild(createItem('Show as Chip', '🏷️', 'chip'));
      menu.appendChild(
        createItem('Show as Preview', '📋', 'unfurl', !canUnfurl && currentMode !== 'unfurl')
      );
      menu.appendChild(createItem('Show as Plain Link', '🔗', 'link'));

      // Add cancel button
      const cancelItem = document.createElement('button');
      cancelItem.className = 'link-menu-item';
      cancelItem.style.cssText = `
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        padding: 12px 16px;
        border: none;
        border-top: 1px solid var(--border-color, #ccc);
        background: transparent;
        text-align: left;
        font-size: 16px;
        cursor: pointer;
        color: #999;
      `;
      cancelItem.innerHTML = `<span style="font-size: 20px;">✕</span><span>Cancel</span>`;
      cancelItem.onclick = () => {
        menu.remove();
        linkMenuElement = null;
      };
      menu.appendChild(cancelItem);

      document.body.appendChild(menu);
      linkMenuElement = menu;

      // Adjust position if menu goes off screen
      const rect = menu.getBoundingClientRect();
      if (rect.right > window.innerWidth) {
        menu.style.left = `${window.innerWidth - rect.width - 10}px`;
      }
      if (rect.bottom > window.innerHeight) {
        menu.style.top = `${y - rect.height}px`;
      }

      // Close on tap outside
      const closeHandler = (e: Event) => {
        if (!menu.contains(e.target as Node)) {
          menu.remove();
          linkMenuElement = null;
          document.removeEventListener('touchstart', closeHandler);
          document.removeEventListener('click', closeHandler);
        }
      };
      setTimeout(() => {
        document.addEventListener('touchstart', closeHandler);
        document.addEventListener('click', closeHandler);
      }, 100);
    };

    const linkLongPressPlugin = new Plugin({
      key: new PluginKey('iOSWebLinkLongPress'),
      view() {
        return {
          update(view) {
            const editorDom = view.dom;

            // Attach long-press handlers to editor
            const handleTouchStart = (e: TouchEvent) => {
              const target = e.target as HTMLElement;
              const touch = e.touches[0];

              // Check if touching a chip, link, or unfurl wrapper
              const chip = target.closest('.link-chip');
              const link = target.closest('a.web-link');
              const unfurlWrapper = target.closest('.oembed-unfurl-wrapper');

              if (chip || link || unfurlWrapper) {
                longPressTarget = (chip || link || unfurlWrapper) as HTMLElement;
                const touchX = touch.clientX;
                const touchY = touch.clientY;

                longPressTimer = setTimeout(() => {
                  if (!longPressTarget) return;

                  let url: string | null | undefined;
                  if (chip) {
                    url = chip.getAttribute('data-url');
                  } else if (link) {
                    url = (link as HTMLAnchorElement).href;
                  } else if (unfurlWrapper) {
                    url = unfurlWrapper.getAttribute('data-url');
                  }
                  if (!url) return;

                  // Find link position in document
                  let pos = view.posAtDOM(longPressTarget, 0);

                  // If it's an unfurl wrapper, we need to search the paragraph before it
                  if (unfurlWrapper) {
                    const $pos = view.state.doc.resolve(Math.max(0, pos - 1));
                    for (let d = $pos.depth; d >= 0; d--) {
                      const node = $pos.node(d);
                      if (node.type.name === 'paragraph') {
                        pos = $pos.start(d);
                        break;
                      }
                    }
                  }

                  // Find the link mark at this position
                  let linkMark: ProseMirrorMark | null = null;
                  let linkFrom = pos;
                  let linkTo = pos;

                  view.state.doc.nodesBetween(
                    Math.max(0, pos - 1),
                    Math.min(view.state.doc.content.size, pos + 200),
                    (node, nodePos) => {
                      if (node.isText && !linkMark) {
                        const mark = node.marks.find((m) => m.type.name === 'link');
                        if (mark && mark.attrs['href'] === url) {
                          linkMark = mark;
                          linkFrom = nodePos;
                          linkTo = nodePos + node.nodeSize;
                        }
                      }
                      return !linkMark;
                    }
                  );

                  if (!linkMark) return;

                  // TypeScript needs help here due to closure-based assignment
                  const foundMark = linkMark as ProseMirrorMark;
                  const currentMode = (foundMark.attrs['displayMode'] as string) || 'auto';
                  const context = detectLinkContext(view.state, pos);
                  const linkCount =
                    context === 'paragraph' ? countLinksInParagraph(view.state, pos) : 0;
                  const canUnfurl = context === 'paragraph' && linkCount === 1;

                  // Show the menu at touch position
                  showLinkMenu(touchX, touchY, linkFrom, linkTo, url, currentMode, canUnfurl);
                }, 500); // 500ms long press
              }
            };

            const handleTouchEnd = () => {
              if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
              }
              longPressTarget = null;
            };

            const handleTouchMove = () => {
              // Cancel long press on movement
              if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
              }
              longPressTarget = null;
            };

            editorDom.addEventListener('touchstart', handleTouchStart, { passive: true });
            editorDom.addEventListener('touchend', handleTouchEnd, { passive: true });
            editorDom.addEventListener('touchmove', handleTouchMove, { passive: true });
            editorDom.addEventListener('touchcancel', handleTouchEnd, { passive: true });
          },
          destroy() {
            // Cleanup handled by editor destroy
            if (linkMenuElement) {
              linkMenuElement.remove();
              linkMenuElement = null;
            }
          },
        };
      },
    });

    // Plugin to bake in displayMode when links are created
    const displayModeBakeInPlugin = new Plugin({
      key: new PluginKey('iOSWebLinkDisplayModeBakeIn'),

      appendTransaction: (transactions, oldState, newState) => {
        // Only process if document changed
        if (!transactions.some((tr) => tr.docChanged)) {
          return null;
        }

        const globalPreference = getIOSLinkDisplayPreference();

        // Track positions of links in old state
        const oldLinkPositions = new Set<string>();
        oldState.doc.descendants((node, pos) => {
          if (!node.isText) return true;
          const linkMark = node.marks.find((m) => m.type.name === 'link');
          if (linkMark) {
            const href = linkMark.attrs['href'] as string;
            oldLinkPositions.add(`${pos}:${href}`);
          }
          return true;
        });

        // Find new links with 'auto' displayMode and bake in the appropriate mode
        const linksToUpdate: {
          pos: number;
          nodeSize: number;
          mark: ProseMirrorMark;
          newDisplayMode: string;
        }[] = [];

        newState.doc.descendants((node, pos) => {
          if (!node.isText) return true;

          const linkMark = node.marks.find((m) => m.type.name === 'link');
          if (!linkMark) return true;

          const href = linkMark.attrs['href'] as string;
          const key = `${pos}:${href}`;

          // Skip if this exact link existed before
          if (oldLinkPositions.has(key)) return true;

          // CRITICAL: Never override an explicitly set displayMode
          const currentDisplayMode = linkMark.attrs['displayMode'] as string | undefined;
          if (
            currentDisplayMode === 'link' ||
            currentDisplayMode === 'chip' ||
            currentDisplayMode === 'unfurl'
          ) {
            return true; // Already has explicit displayMode, don't change it
          }

          // Determine the display mode to bake in based on global preference and context
          let newDisplayMode: string;
          if (globalPreference === 'none') {
            newDisplayMode = 'link';
          } else if (globalPreference === 'chip') {
            // Heading chips render broken, force to link
            const context = detectLinkContext(newState, pos);
            newDisplayMode = context === 'heading' ? 'link' : 'chip';
          } else if (globalPreference === 'link') {
            newDisplayMode = 'link';
          } else {
            // 'unfurl' preference - check context
            const context = detectLinkContext(newState, pos);
            if (context === 'paragraph') {
              const linkCount = countLinksInParagraph(newState, pos);
              newDisplayMode = linkCount === 1 ? 'unfurl' : 'chip';
            } else if (context === 'heading') {
              newDisplayMode = 'link';
            } else if (context === 'code') {
              newDisplayMode = 'link';
            } else {
              newDisplayMode = 'chip';
            }
          }

          linksToUpdate.push({ pos, nodeSize: node.nodeSize, mark: linkMark, newDisplayMode });
          return true;
        });

        // No links to update
        if (linksToUpdate.length === 0) {
          return null;
        }

        // Create transaction to update displayMode
        let tr = newState.tr;
        const linkMarkType = newState.schema.marks['link'];
        if (!linkMarkType) return null;

        // Process in reverse order to maintain positions
        for (const { pos, nodeSize, mark, newDisplayMode } of linksToUpdate.reverse()) {
          const newMark = linkMarkType.create({
            ...mark.attrs,
            displayMode: newDisplayMode,
          });
          tr = tr.removeMark(pos, pos + nodeSize, mark).addMark(pos, pos + nodeSize, newMark);
        }

        return tr;
      },
    });

    // Auto-unfurl plugin - inserts OEmbedUnfurl blocks when links are added in paragraphs
    const autoUnfurlPluginKey = new PluginKey('iOSWebLinkAutoUnfurl');
    const autoUnfurlPlugin = new Plugin({
      key: autoUnfurlPluginKey,

      appendTransaction: (transactions, oldState, newState) => {
        // Only process if document changed
        if (!transactions.some((tr) => tr.docChanged)) {
          return null;
        }

        // Skip if this transaction is from convertLinkDisplayMode
        const skipAutoUnfurl = transactions.some(
          (tr) => tr.getMeta('iOSWebLinkAutoUnfurl')?.skipAutoUnfurl
        );
        if (skipAutoUnfurl) {
          return null;
        }

        // Find new links added in this transaction
        const newLinks: { url: string; linkFrom: number; linkTo: number; paragraphEnd: number }[] =
          [];

        // Track positions of links in old state
        const oldLinkPositions = new Set<string>();
        oldState.doc.descendants((node, pos) => {
          if (!node.isText) return true;
          const linkMark = node.marks.find((m) => m.type.name === 'link');
          if (linkMark) {
            const href = linkMark.attrs['href'] as string;
            oldLinkPositions.add(`${pos}:${href}`);
          }
          return true;
        });

        // Find links in new state that weren't in old state
        newState.doc.descendants((node, pos) => {
          if (!node.isText) return true;

          const linkMark = node.marks.find((m) => m.type.name === 'link');
          if (!linkMark) return true;

          const href = linkMark.attrs['href'] as string;
          const displayMode = linkMark.attrs['displayMode'] as string | undefined;

          // Only process links with displayMode='unfurl'
          if (displayMode !== 'unfurl') return true;

          const key = `${pos}:${href}`;

          // Skip if this exact link existed before
          if (oldLinkPositions.has(key)) return true;

          // Check context - only unfurl in paragraph
          const context = detectLinkContext(newState, pos);
          if (context !== 'paragraph') return true;

          // Find the end of the paragraph
          const $pos = newState.doc.resolve(pos);
          const paragraphEnd = $pos.end($pos.depth);

          // Check if unfurl already exists after this paragraph for this URL
          const nextPos = paragraphEnd + 1;
          if (nextPos < newState.doc.content.size) {
            const nextNode = newState.doc.nodeAt(nextPos);
            if (nextNode?.type.name === 'oembedUnfurl' && nextNode.attrs['url'] === href) {
              return true; // Already has unfurl for this URL
            }
          }

          // Store link positions
          const linkFrom = pos;
          const linkTo = pos + node.nodeSize;

          newLinks.push({ url: href, linkFrom, linkTo, paragraphEnd });
          return true;
        });

        // No new single-link paragraphs found
        if (newLinks.length === 0) {
          return null;
        }

        // Create transaction to insert unfurl blocks
        let tr = newState.tr;

        // Process in reverse order to maintain positions
        for (const link of newLinks.reverse()) {
          // Get the OEmbedUnfurl node type
          const unfurlType = newState.schema.nodes['oembedUnfurl'];
          if (!unfurlType) {
            continue;
          }

          // Create the unfurl node
          const unfurlNode = unfurlType.create({
            url: link.url,
            isLoading: true,
          });

          // Insert after the paragraph (paragraphEnd + 1 is after the closing tag)
          tr = tr.insert(link.paragraphEnd + 1, unfurlNode);
        }

        return tr;
      },
    });

    // Filter out TipTap's paste handler — it checks link.href (which has
    // the protocol prepended by linkifyjs) instead of link.value, so bare
    // domains like "notecove.io" slip through shouldAutoLink.
    const filteredParentPlugins = parentPlugins.filter(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (p: any) => !String(p.key).startsWith('handlePasteLink$')
    );

    // Our corrected paste handler that requires an explicit http/https scheme.
    // TipTap's default pasteHandler checks link.href (protocol-prepended by
    // linkifyjs), so bare domains like "notecove.io" slip through. We check
    // the raw pasted text instead.
    const correctedPasteHandlerPlugin = new Plugin({
      key: new PluginKey('iOSHandlePasteLink'),
      props: {
        handlePaste: (view, _event, slice) => {
          const { selection } = view.state;
          if (selection.empty) return false;

          let textContent = '';
          slice.content.forEach((node) => {
            textContent += node.textContent;
          });

          // Only accept pasted text that is a valid URL with explicit scheme
          const trimmedText = textContent.trim();
          if (
            !trimmedText ||
            (!isValidWebUrl(trimmedText) && !isAllowedAppSchemeUrl(trimmedText))
          ) {
            return false;
          }

          if (!editorInstance) return false;
          return editorInstance.commands.setMark('link', { href: textContent.trim() });
        },
      },
    });

    // Put our plugins BEFORE parentPlugins so they run first
    return [
      chipDecorationPlugin,
      displayModeBakeInPlugin,
      autoUnfurlPlugin,
      linkLongPressPlugin,
      correctedPasteHandlerPlugin,
      ...filteredParentPlugins,
    ];
  },
});

// Export the chip plugin key for external use
export { chipPluginKey };

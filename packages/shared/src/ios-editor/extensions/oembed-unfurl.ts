/**
 * iOS OEmbed Unfurl Extension
 *
 * TipTap Node for rendering URL previews (oEmbed cards).
 * Communicates with Swift for fetching metadata.
 */

import { Node, mergeAttributes } from '@tiptap/core';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { postToSwift } from '../swift-bridge.js';
import { escapeHtml, generateRequestId } from '../utils.js';

// Extend TipTap's Commands interface
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    oembedUnfurl: {
      insertUnfurl: (url: string) => ReturnType;
      updateUnfurl: (attrs: Partial<OEmbedUnfurlAttrs>) => ReturnType;
      deleteUnfurl: () => ReturnType;
    };
  }
}

/**
 * OEmbedUnfurl node attributes - compatible with desktop
 */
export interface OEmbedUnfurlAttrs {
  url: string;
  oembedType: string | null;
  title: string | null;
  description: string | null;
  thumbnailUrl: string | null;
  providerName: string | null;
  providerUrl: string | null;
  authorName: string | null;
  html: string | null;
  width: number | null;
  height: number | null;
  fetchedAt: number | null;
  isLoading: boolean;
  error: string | null;
  errorType: string | null;
}

/**
 * Pending oEmbed fetch requests (requestId -> position callback)
 */
const pendingOEmbedRequests = new Map<
  string,
  { getPos: () => number | undefined; attrs: OEmbedUnfurlAttrs }
>();

// Store editor reference for handling results
let editorInstance: any = null;

/**
 * Set the editor instance for handling oEmbed results
 */
export function setOEmbedEditor(editor: any): void {
  editorInstance = editor;
}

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
 * Handle oEmbed fetch result from Swift
 */
export function handleOEmbedResult(
  requestId: string,
  result: {
    success: boolean;
    data?: {
      type: string;
      title?: string;
      description?: string;
      thumbnail_url?: string;
      provider_name?: string;
      provider_url?: string;
      author_name?: string;
      html?: string;
      width?: number;
      height?: number;
    };
    error?: string;
    errorType?: string;
  }
): void {
  const pending = pendingOEmbedRequests.get(requestId);
  if (!pending) return;

  pendingOEmbedRequests.delete(requestId);

  const pos = pending.getPos();
  if (typeof pos !== 'number' || !editorInstance) return;

  const attrs = pending.attrs;

  if (result.success && result.data) {
    const tr = editorInstance.state.tr.setNodeMarkup(pos, undefined, {
      ...attrs,
      oembedType: result.data.type,
      title: result.data.title ?? null,
      description: result.data.description ?? result.data.author_name ?? null,
      thumbnailUrl: result.data.thumbnail_url ?? null,
      providerName: result.data.provider_name ?? null,
      providerUrl: result.data.provider_url ?? null,
      authorName: result.data.author_name ?? null,
      html: result.data.html ?? null,
      width: result.data.width ?? null,
      height: result.data.height ?? null,
      fetchedAt: Date.now(),
      isLoading: false,
      error: null,
      errorType: null,
    });
    editorInstance.view.dispatch(tr);
  } else {
    const tr = editorInstance.state.tr.setNodeMarkup(pos, undefined, {
      ...attrs,
      isLoading: false,
      error: result.error ?? 'Failed to fetch preview',
      errorType: result.errorType ?? null,
    });
    editorInstance.view.dispatch(tr);
  }
}

/**
 * OEmbedUnfurl TipTap Node Extension for iOS
 *
 * Simplified version that renders basic HTML and communicates with Swift for fetching.
 * Compatible with desktop CRDT structure.
 */
export const iOSOEmbedUnfurl = Node.create({
  name: 'oembedUnfurl',

  group: 'block',

  atom: true,

  draggable: true,

  addAttributes() {
    return {
      url: { default: '' },
      oembedType: { default: null },
      title: { default: null },
      description: { default: null },
      thumbnailUrl: { default: null },
      providerName: { default: null },
      providerUrl: { default: null },
      authorName: { default: null },
      html: { default: null },
      width: { default: null },
      height: { default: null },
      fetchedAt: { default: null },
      isLoading: { default: false },
      error: { default: null },
      errorType: { default: null },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-oembed-unfurl]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-oembed-unfurl': '' })];
  },

  addCommands() {
    return {
      insertUnfurl:
        (url: string) =>
        ({
          commands,
        }: {
          commands: {
            insertContent: (content: { type: string; attrs: object }) => boolean;
          };
        }) => {
          return commands.insertContent({
            type: this.name,
            attrs: { url, isLoading: true },
          });
        },
      updateUnfurl:
        (attrs: Partial<OEmbedUnfurlAttrs>) =>
        ({
          commands,
        }: {
          commands: { updateAttributes: (name: string, attrs: object) => boolean };
        }) => {
          return commands.updateAttributes(this.name, attrs);
        },
      deleteUnfurl:
        () =>
        ({ commands }: { commands: { deleteNode: (name: string) => boolean } }) => {
          return commands.deleteNode(this.name);
        },
    };
  },

  addNodeView() {
    return ({ node, getPos, editor: nodeEditor }) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'oembed-unfurl-wrapper';
      wrapper.contentEditable = 'false';
      wrapper.setAttribute('data-url', node.attrs['url']);

      const renderCard = (attrs: OEmbedUnfurlAttrs) => {
        const domain = extractDomain(attrs.url);

        if (attrs.isLoading) {
          // Loading state
          wrapper.innerHTML = `
            <div class="unfurl-card unfurl-loading">
              <div class="unfurl-skeleton">
                <div class="skeleton-title"></div>
                <div class="skeleton-desc"></div>
                <div class="skeleton-meta"></div>
              </div>
            </div>
          `;
        } else if (attrs.error) {
          // Error state
          wrapper.innerHTML = `
            <div class="unfurl-card unfurl-error">
              <div class="unfurl-error-content">
                <span class="unfurl-error-icon">⚠️</span>
                <span class="unfurl-error-text">Preview not available</span>
                <button class="unfurl-retry-btn" data-action="retry">Try Again</button>
                <button class="unfurl-delete-btn" data-action="delete">✕</button>
              </div>
            </div>
          `;
        } else {
          // Success state - render preview card matching desktop layout
          const thumbnailHtml = attrs.thumbnailUrl
            ? `<img class="unfurl-thumbnail" src="${attrs.thumbnailUrl}" alt="" loading="lazy" />`
            : '';
          const titleText = attrs.title || attrs.url;
          const providerText = attrs.providerName || domain;

          wrapper.innerHTML = `
            <div class="unfurl-card">
              ${thumbnailHtml}
              <div class="unfurl-content">
                <div class="unfurl-title">${escapeHtml(titleText)}</div>
                <div class="unfurl-meta">
                  <span class="unfurl-provider">${escapeHtml(providerText)}</span>
                </div>
              </div>
            </div>
          `;
        }

        // Add click handlers
        wrapper.querySelectorAll('[data-action]').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const action = (btn as HTMLElement).dataset.action;
            const pos = typeof getPos === 'function' ? getPos() : undefined;

            if (action === 'open') {
              postToSwift('openUrl', { url: attrs.url });
            } else if (action === 'refresh' || action === 'retry') {
              if (typeof pos === 'number') {
                // Set loading state
                const tr = nodeEditor.state.tr.setNodeMarkup(pos, undefined, {
                  ...attrs,
                  isLoading: true,
                  error: null,
                  errorType: null,
                });
                nodeEditor.view.dispatch(tr);
                // Request fetch from Swift
                requestOEmbedFetch(attrs.url, getPos, attrs);
              }
            } else if (action === 'delete') {
              if (typeof pos === 'number') {
                const tr = nodeEditor.state.tr.delete(pos, pos + node.nodeSize);
                nodeEditor.view.dispatch(tr);
              }
            }
          });
        });

        // Make the card itself clickable to open the URL
        const card = wrapper.querySelector('.unfurl-card');
        if (card && !attrs.isLoading && !attrs.error) {
          card.addEventListener('click', () => {
            postToSwift('openUrl', { url: attrs.url });
          });
        }
      };

      const requestOEmbedFetch = (
        url: string,
        posGetter: () => number | undefined,
        attrs: OEmbedUnfurlAttrs
      ) => {
        const requestId = generateRequestId();
        pendingOEmbedRequests.set(requestId, { getPos: posGetter, attrs });
        postToSwift('fetchOEmbed', { url, requestId });
      };

      // Initial render
      const attrs = node.attrs as OEmbedUnfurlAttrs;
      renderCard(attrs);

      // If loading and no data yet, request fetch from Swift
      if (attrs.isLoading && !attrs.title && !attrs.fetchedAt) {
        requestOEmbedFetch(attrs.url, getPos, attrs);
      }

      return {
        dom: wrapper,
        update: (updatedNode: ProseMirrorNode) => {
          if (updatedNode.type.name !== 'oembedUnfurl') return false;
          renderCard(updatedNode.attrs as OEmbedUnfurlAttrs);
          return true;
        },
        destroy: () => {
          // Cleanup if needed
        },
      };
    };
  },
});

/**
 * iOS NotecoveImage Node
 *
 * A simplified block node for displaying images stored in sync directories.
 * Images are loaded via the notecove:// URL scheme which is handled by Swift's WKURLSchemeHandler.
 */

import { Node, mergeAttributes } from '@tiptap/core';

/**
 * NotecoveImage attributes
 */
export interface NotecoveImageAttrs {
  imageId: string | null;
  sdId: string | null;
  alt: string;
  caption: string;
  width: string | null;
  linkHref: string | null;
}

// Extend TipTap's Commands interface
declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    notecoveImage: {
      insertNotecoveImage: (attrs: Partial<NotecoveImageAttrs>) => ReturnType;
    };
  }
}

/**
 * NotecoveImage TipTap Node Extension
 */
export const NotecoveImage = Node.create({
  name: 'notecoveImage',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      imageId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-image-id'),
        renderHTML: (attributes: NotecoveImageAttrs) => {
          if (!attributes.imageId) return {};
          return { 'data-image-id': attributes.imageId };
        },
      },
      sdId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-sd-id'),
        renderHTML: (attributes: NotecoveImageAttrs) => {
          if (!attributes.sdId) return {};
          return { 'data-sd-id': attributes.sdId };
        },
      },
      alt: {
        default: '',
        parseHTML: (element) => {
          const img = element.querySelector('img');
          return img?.getAttribute('alt') ?? '';
        },
        renderHTML: () => ({}),
      },
      caption: {
        default: '',
        parseHTML: (element) => {
          const figcaption = element.querySelector('figcaption');
          return figcaption?.textContent ?? '';
        },
        renderHTML: () => ({}),
      },
      width: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-width'),
        renderHTML: (attributes: NotecoveImageAttrs) => {
          if (!attributes.width) return {};
          return { 'data-width': attributes.width };
        },
      },
      linkHref: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-link-href'),
        renderHTML: (attributes: NotecoveImageAttrs) => {
          if (!attributes.linkHref) return {};
          return { 'data-link-href': attributes.linkHref };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'figure.notecove-image' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    // Access attributes from node.attrs, not HTMLAttributes (which contains rendered HTML attrs)
    const { imageId, sdId, alt, caption, width } = node.attrs as NotecoveImageAttrs;

    // Build the image src using the notecove:// scheme
    // New format imageIds (notes_{noteId}_{attachmentId} or tasks_{taskId}_{attachmentId})
    // use notecove://media/{itemType}/{sdId}/{itemId}/{attachmentId}
    // Legacy hash-based imageIds use notecove://image/{sdId}/{imageId}
    let src = '';
    if (imageId && sdId) {
      const mediaRefMatch = imageId.match(/^(notes|tasks)_(.+)_([a-zA-Z0-9]+)$/);
      if (mediaRefMatch) {
        const itemType = mediaRefMatch[1] === 'notes' ? 'note' : 'task';
        const itemId = mediaRefMatch[2];
        const attachmentId = mediaRefMatch[3];
        src = `notecove://media/${itemType}/${sdId}/${itemId}/${attachmentId}`;
      } else {
        src = `notecove://image/${sdId}/${imageId}`;
      }
    }
    console.log(`[NotecoveImage] renderHTML: imageId=${imageId}, sdId=${sdId}, src=${src}`);

    // Build style for width
    const imgStyle = width ? `width: ${width}` : '';

    return [
      'figure',
      mergeAttributes(HTMLAttributes, { class: 'notecove-image' }),
      ['img', { src, alt, style: imgStyle, class: 'notecove-image-element' }],
      caption ? ['figcaption', {}, caption] : ['figcaption', { style: 'display: none' }],
    ];
  },

  addCommands() {
    return {
      insertNotecoveImage:
        (attrs: Partial<NotecoveImageAttrs>) =>
        ({
          commands,
        }: {
          commands: { insertContent: (content: { type: string; attrs: object }) => boolean };
        }) => {
          return commands.insertContent({
            type: this.name,
            attrs,
          });
        },
    };
  },
});

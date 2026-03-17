/**
 * Markdown import/export utilities
 */

export {
  markdownToProsemirror,
  markdownToProsemirrorWithMetadata,
  extractImageReferences,
  resolveImportImages,
  liftImagesToBlockLevel,
  extractLinkReferences,
  convertLinksToImportMarkers,
  resolveImportLinkMarkers,
  processWikilinks,
  resolveWikilinkMarkers,
  type ImageReference,
  type LinkReference,
  type MarkdownToProsemirrorOptions,
  type MarkdownToProsemirrorResult,
} from './markdown-to-prosemirror.js';
export {
  prosemirrorJsonToYXmlFragment,
  appendProsemirrorJsonToYXmlFragment,
  buildDetachedYjsNodes,
  type ProseMirrorNode,
  type ProseMirrorMark,
} from './prosemirror-to-yjs.js';
export {
  extractFrontmatter,
  generateFrontmatter,
  type FrontmatterMetadata,
  type FrontmatterResult,
} from './frontmatter.js';

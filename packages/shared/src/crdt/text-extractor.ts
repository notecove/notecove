/**
 * Text Extraction Utility
 *
 * Extracts plain text from Yjs XmlFragment documents with proper newline handling.
 * Used for generating searchable content and snippets for the notes list.
 */

import * as Y from 'yjs';
import { TASK_LINK_PATTERN } from '../utils/task-link-patterns.js';
import { LINK_PATTERN, NOTE_LINK_PATTERN } from '../utils/link-extractor.js';

/**
 * Extract plain text from an XmlText node without formatting tags.
 *
 * Y.XmlText.toString() includes formatting as XML tags (e.g., <bold>text</bold>).
 * We use toDelta() to get just the text content.
 *
 * @param xmlText - The Y.XmlText to extract text from
 * @returns Plain text content without formatting
 */
function extractPlainTextFromXmlText(xmlText: Y.XmlText): string {
  const delta = xmlText.toDelta() as Array<{ insert?: string | object }>;
  return delta.map((op) => (typeof op.insert === 'string' ? op.insert : '')).join('');
}

/**
 * Extract all text from a Yjs XmlFragment with proper newlines between blocks.
 *
 * Each top-level block element (paragraph, heading, code block, etc.) is
 * separated by a newline. Internal structure (bold, italic, links) is
 * flattened to plain text.
 *
 * @param fragment - The Y.XmlFragment containing the document content
 * @returns Plain text with newlines between block elements
 */
export function extractTextFromFragment(fragment: Y.XmlFragment): string {
  const lines: string[] = [];

  fragment.forEach((node) => {
    if (node instanceof Y.XmlElement) {
      const text = extractTextFromElement(node);
      lines.push(text);
    } else if (node instanceof Y.XmlText) {
      const text = extractPlainTextFromXmlText(node);
      lines.push(text);
    }
  });

  return lines.join('\n');
}

/** Atom node types that should emit placeholder text for content detection. */
const ATTACHMENT_PLACEHOLDERS: Record<string, string> = {
  notecoveImage: '[image]',
  notecovePdf: '[pdf]',
  notecoveVideo: '[video]',
  oembedUnfurl: '[embed]',
};

/**
 * Extract all text from a Yjs XmlElement recursively.
 *
 * Concatenates text from all child nodes without adding separators,
 * preserving the natural flow of inline content. Atom nodes (attachments,
 * embeds) emit placeholder text so content detection treats them as non-empty.
 *
 * @param element - The Y.XmlElement to extract text from
 * @returns Plain text content
 */
function extractTextFromElement(element: Y.XmlElement): string {
  const placeholder = ATTACHMENT_PLACEHOLDERS[element.nodeName];
  if (placeholder) {
    return placeholder;
  }

  let text = '';

  element.forEach((child) => {
    if (child instanceof Y.XmlText) {
      text += extractPlainTextFromXmlText(child);
    } else if (child instanceof Y.XmlElement) {
      text += extractTextFromElement(child);
    }
  });

  return text;
}

/**
 * Extract a snippet from plain text, skipping the title line and empty lines.
 *
 * The snippet is meant for display in the notes list as a preview of content.
 * It skips the first line (assumed to be the title) and any following empty lines,
 * then takes up to `maxLength` characters.
 *
 * @param text - Plain text with newlines
 * @param maxLength - Maximum length of the snippet (default 200)
 * @returns The snippet text
 */
export function extractSnippet(text: string, maxLength = 200, skipTitle = true): string {
  const lines = text.split('\n');

  // Skip first line (title) for notes; tasks store title in metadata so content has no title line
  const contentLines = skipTitle ? lines.slice(1) : lines;

  // Filter out empty/whitespace-only lines
  const nonEmptyLines = contentLines.filter((line) => line.trim().length > 0);

  // Join and truncate
  let content = nonEmptyLines.join('\n');

  // Clean up task link syntax [[T:id|title]] -> title
  const taskLinkRegex = new RegExp(TASK_LINK_PATTERN.source, 'gi');
  content = content.replace(taskLinkRegex, (_match: string, _id: string, title: string) => title);

  // Clean up note link syntax [[id|title]] -> title
  const noteLinkRegex = new RegExp(LINK_PATTERN.source, 'gi');
  content = content.replace(noteLinkRegex, (_match: string, _id: string, title: string) => title);

  // Clean up [[N:id|title]] note link alias -> title
  const noteLinkAliasRegex = new RegExp(NOTE_LINK_PATTERN.source, 'gi');
  content = content.replace(
    noteLinkAliasRegex,
    (_match: string, _id: string, title: string) => title
  );

  return content.substring(0, maxLength);
}

/**
 * Extract both full text and snippet from a Yjs XmlFragment.
 *
 * Convenience function that combines extractTextFromFragment and extractSnippet.
 *
 * @param fragment - The Y.XmlFragment containing the document content
 * @param snippetMaxLength - Maximum length of the snippet (default 200)
 * @returns Object with contentText and contentPreview
 */
export function extractTextAndSnippet(
  fragment: Y.XmlFragment,
  snippetMaxLength = 200,
  skipTitle = true
): { contentText: string; contentPreview: string } {
  const contentText = extractTextFromFragment(fragment);
  const contentPreview = extractSnippet(contentText, snippetMaxLength, skipTitle);

  return { contentText, contentPreview };
}

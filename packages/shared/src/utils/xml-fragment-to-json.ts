/**
 * Y.XmlFragment to ProseMirror JSON Conversion
 *
 * Converts Y.js XmlFragment to ProseMirror/TipTap JSON format.
 */

import * as Y from 'yjs';

export interface ProseMirrorJSON {
  type: string;
  attrs?: Record<string, unknown>;
  content?: ProseMirrorJSON[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

/**
 * Convert Y.XmlFragment to ProseMirror JSON format
 */
export function xmlFragmentToJson(fragment: Y.XmlFragment): ProseMirrorJSON {
  const content: ProseMirrorJSON[] = [];

  fragment.forEach((item) => {
    if (item instanceof Y.XmlElement) {
      content.push(xmlElementToJson(item));
    } else if (item instanceof Y.XmlText) {
      const textContent = xmlTextToJson(item);
      if (textContent.length > 0) {
        content.push(...textContent);
      }
    }
  });

  return { type: 'doc', content };
}

/**
 * Convert Y.XmlElement to ProseMirror JSON
 */
function xmlElementToJson(element: Y.XmlElement): ProseMirrorJSON {
  const nodeName = element.nodeName;
  const result: ProseMirrorJSON = { type: nodeName };

  // Get attributes
  const attrs = element.getAttributes();
  if (Object.keys(attrs).length > 0) {
    result.attrs = attrs;
  }

  // Get children
  const content: ProseMirrorJSON[] = [];
  element.forEach((child) => {
    if (child instanceof Y.XmlElement) {
      content.push(xmlElementToJson(child));
    } else if (child instanceof Y.XmlText) {
      const textContent = xmlTextToJson(child);
      content.push(...textContent);
    }
  });

  if (content.length > 0) {
    result.content = content;
  }

  return result;
}

/**
 * Convert Y.XmlText to ProseMirror JSON (handles formatting/marks)
 */
function xmlTextToJson(xmlText: Y.XmlText): ProseMirrorJSON[] {
  const result: ProseMirrorJSON[] = [];

  // Y.XmlText can have multiple "deltas" with different formatting
  const deltas = xmlText.toDelta() as {
    insert?: string;
    attributes?: Record<string, unknown>;
  }[];

  for (const delta of deltas) {
    if (typeof delta.insert === 'string') {
      const textNode: ProseMirrorJSON = {
        type: 'text',
        text: delta.insert,
      };

      // Convert attributes to marks
      if (delta.attributes && Object.keys(delta.attributes).length > 0) {
        textNode.marks = [];
        for (const [key, value] of Object.entries(delta.attributes)) {
          // Handle stackable marks like commentMark which use unique suffixes
          const markType = key.includes('--') ? (key.split('--')[0] ?? key) : key;

          if (typeof value === 'boolean') {
            // Simple boolean marks (bold, italic, etc.)
            textNode.marks.push({ type: markType });
          } else if (typeof value === 'object' && value !== null) {
            // Marks with attributes (link, etc.)
            textNode.marks.push({
              type: markType,
              attrs: value as Record<string, unknown>,
            });
          } else if (value !== null && value !== undefined) {
            // Other values become attrs
            textNode.marks.push({
              type: markType,
              attrs: { [key]: value },
            });
          }
        }

        // Clean up empty marks array
        if (textNode.marks.length === 0) {
          delete textNode.marks;
        }
      }

      result.push(textNode);
    }
  }

  return result;
}

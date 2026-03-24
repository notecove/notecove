/**
 * History diff utility — compute character-level text diff between two Yjs document states.
 */

import * as Y from 'yjs';
import { diffChars } from 'diff';
import { extractTextContent } from './state-reconstructor.js';
import { xmlFragmentToJson } from '../utils/xml-fragment-to-json.js';
import { prosemirrorToMarkdown } from '../utils/prosemirror-to-markdown.js';

export interface DiffHunk {
  type: 'insert' | 'delete' | 'equal';
  text: string;
}

export interface DiffResult {
  textA: string;
  textB: string;
  markdownA: string;
  markdownB: string;
  hunks: DiffHunk[];
}

/**
 * Compute a character-level text diff between two Yjs documents.
 * Extracts plain text from the `content` XmlFragment of each doc and diffs them.
 *
 * @param docA - The "before" document state
 * @param docB - The "after" document state
 * @returns DiffResult with character-level hunks (only changed hunks — equal runs are omitted
 *          from `hunks` unless there are no changes, in which case `hunks` is empty)
 */
function docToMarkdown(doc: Y.Doc): string {
  try {
    const fragment = doc.getXmlFragment('content');
    const pmJson = xmlFragmentToJson(fragment);
    return prosemirrorToMarkdown(pmJson);
  } catch {
    return '';
  }
}

export function computeTextDiff(docA: Y.Doc, docB: Y.Doc): DiffResult {
  const textA = extractTextContent(docA);
  const textB = extractTextContent(docB);
  const markdownA = docToMarkdown(docA);
  const markdownB = docToMarkdown(docB);

  const changes = diffChars(textA, textB);

  const hunks: DiffHunk[] = [];
  for (const change of changes) {
    if (change.added) {
      hunks.push({ type: 'insert', text: change.value });
    } else if (change.removed) {
      hunks.push({ type: 'delete', text: change.value });
    }
    // Equal runs are not included — callers can reconstruct context if needed
  }

  return { textA, textB, markdownA, markdownB, hunks };
}

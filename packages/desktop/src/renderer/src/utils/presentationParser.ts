/**
 * Presentation Mode Parser
 *
 * Parses TipTap JSONContent into an array of slides for Presentation Mode.
 *
 * Rules:
 * - H1 (heading level 1) nodes mark the start of a new slide; the heading text
 *   becomes the slide title.
 * - Any content before the first H1 forms an untitled slide (title = '').
 * - Speaker notes are extracted in two forms:
 *   1. Single-line:  a paragraph whose full text starts with `:::speaker` and
 *      ends with `:::` — the content between is the note.
 *   2. Multi-line block: a paragraph whose full text is exactly `:::speaker`
 *      opens a block; all subsequent nodes up to a paragraph that is exactly
 *      `:::` (or the next H1 / end of document) are collected as speaker notes.
 * - Speaker note paragraphs are removed from the slide body.
 * - All other nodes between H1 boundaries are slide body nodes.
 */

import type { JSONContent } from '@tiptap/core';

export interface Slide {
  /** The H1 heading text, or '' if the slide has no H1 */
  title: string;
  /** All non-speaker-note nodes in the slide (in document order) */
  bodyNodes: JSONContent[];
  /**
   * Speaker notes as plain text (useful for existence checks and simple display).
   * Derived from speakerNotesNodes.
   */
  speakerNotes: string;
  /**
   * Speaker notes as raw JSONContent nodes, preserving all formatting (lists,
   * bold, code blocks, etc.). Use this for rich rendering.
   */
  speakerNotesNodes: JSONContent[];
}

/**
 * Extract the plain text from a JSONContent node by joining all descendant text nodes.
 */
function extractText(node: JSONContent): string {
  if (node.type === 'text') {
    return node.text ?? '';
  }
  if (!node.content) return '';
  return node.content.map(extractText).join('');
}

const SPEAKER_SUFFIX = ':::';

// Matches :::speaker or ::: speaker (with optional space after :::)
const SPEAKER_PREFIX_RE = /^:::\s*speaker/;

type SpeakerNodeKind =
  | { kind: 'single'; notes: string } // :::speaker content :::
  | { kind: 'block-start' } // :::speaker  (opens a multi-line block)
  | { kind: 'block-end' } // :::            (closes a multi-line block)
  | { kind: 'none' };

function classifySpeakerNode(node: JSONContent): SpeakerNodeKind {
  if (node.type !== 'paragraph') return { kind: 'none' };

  const text = extractText(node).trim();

  // Block end: paragraph is exactly :::
  if (text === SPEAKER_SUFFIX) return { kind: 'block-end' };

  // Must start with :::speaker (or ::: speaker) to be a speaker node
  const prefixMatch = SPEAKER_PREFIX_RE.exec(text);
  if (!prefixMatch) return { kind: 'none' };

  const afterPrefix = text.slice(prefixMatch[0].length);

  // Block start: :::speaker with nothing (or only whitespace) after it
  if (afterPrefix.trim() === '') return { kind: 'block-start' };

  // Single-line: :::speaker content ::: — ends with ::: and has content between
  if (afterPrefix.trimEnd().endsWith(SPEAKER_SUFFIX)) {
    const inner = afterPrefix
      .trimEnd()
      .slice(0, afterPrefix.trimEnd().lastIndexOf(SPEAKER_SUFFIX))
      .trim();
    return { kind: 'single', notes: inner };
  }

  // :::speaker with content but no closing ::: — treat as block start
  return { kind: 'block-start' };
}

function emptySlide(title: string): Slide {
  return { title, bodyNodes: [], speakerNotes: '', speakerNotesNodes: [] };
}

/**
 * Parse TipTap JSONContent into an array of Slide objects.
 */
export function parsePresentation(content: JSONContent): Slide[] {
  const topNodes = content.content ?? [];

  if (topNodes.length === 0) {
    return [emptySlide('')];
  }

  const slides: Slide[] = [];
  let currentSlide: Slide = emptySlide('');
  let inSpeakerBlock = false;
  let speakerBlockNodes: JSONContent[] = [];

  const closeSpeakerBlock = (): void => {
    if (inSpeakerBlock) {
      currentSlide.speakerNotesNodes = speakerBlockNodes;
      currentSlide.speakerNotes = speakerBlockNodes.map(extractText).join('\n\n');
      inSpeakerBlock = false;
      speakerBlockNodes = [];
    }
  };

  for (const node of topNodes) {
    if (node.type === 'heading' && Number(node.attrs?.['level']) === 1) {
      // Close any open speaker block before starting a new slide
      closeSpeakerBlock();

      // Push the current slide if it has any content
      if (
        currentSlide.title !== '' ||
        currentSlide.bodyNodes.length > 0 ||
        currentSlide.speakerNotes !== ''
      ) {
        slides.push(currentSlide);
      }

      currentSlide = emptySlide(extractText(node));
      continue;
    }

    if (inSpeakerBlock) {
      const classified = classifySpeakerNode(node);
      if (classified.kind === 'block-end') {
        closeSpeakerBlock();
      } else {
        speakerBlockNodes.push(node);
      }
      continue;
    }

    // Not in a speaker block — classify the node
    const classified = classifySpeakerNode(node);
    if (classified.kind === 'single') {
      // Wrap extracted text in a paragraph node for rich rendering
      const notesNode: JSONContent = {
        type: 'paragraph',
        content: [{ type: 'text', text: classified.notes }],
      };
      currentSlide.speakerNotes = classified.notes;
      currentSlide.speakerNotesNodes = [notesNode];
    } else if (classified.kind === 'block-start') {
      inSpeakerBlock = true;
      speakerBlockNodes = [];
    } else {
      // 'none' or 'block-end' outside a speaker block → body node
      currentSlide.bodyNodes.push(node);
    }
  }

  // Close any open speaker block at end of document
  closeSpeakerBlock();

  // Push the last slide
  slides.push(currentSlide);

  return slides;
}

/**
 * iOS SearchAndReplace Extension
 *
 * Adapted from the desktop SearchAndReplace extension
 * (packages/desktop/src/renderer/src/components/EditorPanel/extensions/SearchAndReplace.ts)
 *
 * Key differences from desktop:
 * - No replace functionality (find-only on iOS)
 * - Posts searchMatchUpdate to Swift via postToSwift on every match change
 *
 * Link-aware search:
 * - Task/note link chips are searchable by their display text (title + slug),
 *   not their raw [[T:id|...]] syntax
 * - Link matches are flagged with isLink: true
 */

import { Extension } from '@tiptap/core';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Node as PMNode } from '@tiptap/pm/model';
import { TASK_LINK_PATTERN } from '../../utils/task-link-patterns.js';
import { LINK_WITH_HEADING_PATTERN } from '../../utils/link-extractor.js';
import { getTaskDisplayTextForSearch } from './task-link.js';
import { getNoteDisplayTextForSearch } from './inter-note-link.js';
import { postToSwift } from '../swift-bridge.js';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    iOSSearchAndReplace: {
      setSearchTerm: (searchTerm: string) => ReturnType;
      setCaseSensitive: (caseSensitive: boolean) => ReturnType;
      nextSearchResult: () => ReturnType;
      previousSearchResult: () => ReturnType;
      clearSearch: () => ReturnType;
    };
  }
}

/** A search result that may be a plain text match or a link chip match. */
export type SearchMatch = { from: number; to: number; isLink: boolean };

interface TextNodesWithPosition {
  text: string;
  pos: number;
}

/** Resolvers for link display text — injected for testability. */
interface LinkDisplayResolvers {
  getTaskDisplayText?: (taskId: string, embeddedTitle: string) => string;
  getNoteDisplayText?: (noteId: string, embeddedTitle: string) => string;
}

interface LinkRange {
  from: number;
  to: number;
  displayText: string;
}

interface ProcessedSearches {
  decorationsToReturn: DecorationSet;
  results: SearchMatch[];
}

/**
 * Build the regex for a search term.
 * Exported for testing.
 */
export const getRegexForSearch = (
  s: string,
  disableRegex: boolean,
  caseSensitive: boolean
): RegExp => {
  return RegExp(
    disableRegex ? s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : s,
    caseSensitive ? 'gu' : 'gui'
  );
};

/**
 * Collect all task/note link ranges in the document with their resolved display text.
 */
function collectLinkRanges(doc: PMNode, resolvers: LinkDisplayResolvers): LinkRange[] {
  const ranges: LinkRange[] = [];

  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    const text = node.text;

    // Task links: [[T:taskId|title]]
    const taskRegex = new RegExp(TASK_LINK_PATTERN.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = taskRegex.exec(text)) !== null) {
      const taskId = m[1] ?? '';
      const embeddedTitle = m[2] ?? '';
      const displayText = resolvers.getTaskDisplayText
        ? resolvers.getTaskDisplayText(taskId, embeddedTitle)
        : embeddedTitle;
      ranges.push({ from: pos + m.index, to: pos + m.index + m[0].length, displayText });
    }

    // Note links: [[noteId|title]] and [[noteId#headingId|title]]
    // LINK_WITH_HEADING_PATTERN won't match task links because the ID format differs
    const noteRegex = new RegExp(LINK_WITH_HEADING_PATTERN.source, 'gi');
    while ((m = noteRegex.exec(text)) !== null) {
      const noteId = m[1] ?? '';
      const embeddedTitle = m[3] ?? '';
      const displayText =
        resolvers.getNoteDisplayText && noteId
          ? resolvers.getNoteDisplayText(noteId, embeddedTitle)
          : embeddedTitle;
      ranges.push({ from: pos + m.index, to: pos + m.index + m[0].length, displayText });
    }
  });

  return ranges;
}

/**
 * Process the document for search matches, link-aware.
 *
 * - Plain text matches outside link ranges produce `search-result` decorations.
 * - Matches within link syntax (raw [[T:...]] text) are skipped; instead the
 *   link's display text (title + slug) is searched and the full link range gets
 *   a `link-search-result` decoration when matched.
 * - Results include an `isLink` flag.
 *
 * Exported for unit testing.
 */
export function processSearches(
  doc: PMNode,
  searchTerm: RegExp,
  searchResultClass: string,
  resultIndex: number,
  resolvers: LinkDisplayResolvers = {}
): ProcessedSearches {
  const decorations: Decoration[] = [];
  const results: SearchMatch[] = [];

  // Step 1: Collect all link ranges with their resolved display text
  const linkRanges = collectLinkRanges(doc, resolvers);

  // Step 2: Collect grouped text nodes (handles bold/italic inline mark boundaries)
  let textNodesWithPosition: TextNodesWithPosition[] = [];
  let index = 0;

  doc.descendants((node, pos) => {
    if (node.isText) {
      const existing = textNodesWithPosition[index];
      if (existing) {
        textNodesWithPosition[index] = {
          text: existing.text + (node.text ?? ''),
          pos: existing.pos,
        };
      } else {
        textNodesWithPosition[index] = {
          text: node.text ?? '',
          pos,
        };
      }
    } else {
      index += 1;
    }
  });

  textNodesWithPosition = textNodesWithPosition.filter(Boolean);

  // Step 3: Find plain text matches, skipping those that overlap with link ranges
  for (const element of textNodesWithPosition) {
    const { text, pos } = element;
    const matches = Array.from(text.matchAll(searchTerm)).filter(([matchText]) => matchText.trim());

    for (const m of matches) {
      if (m[0] === '') break;

      const matchIndex = m.index;
      const from = pos + matchIndex;
      const to = from + m[0].length;

      // Skip matches that overlap with any link range — handled via display text in Step 4
      const overlapsLink = linkRanges.some((lr) => from < lr.to && to > lr.from);
      if (overlapsLink) continue;

      results.push({ from, to, isLink: false });
    }
  }

  // Step 4: Search each link's display text
  for (const lr of linkRanges) {
    const displayRegex = new RegExp(searchTerm.source, searchTerm.flags);
    const hasMatch = Array.from(lr.displayText.matchAll(displayRegex)).some((m) => m[0].trim());
    if (hasMatch) {
      results.push({ from: lr.from, to: lr.to, isLink: true });
    }
  }

  // Sort by document position for consistent navigation
  results.sort((a, b) => a.from - b.from);

  // Step 5: Build decorations
  for (let i = 0; i < results.length; i += 1) {
    const r = results[i];
    if (!r) continue;
    const isCurrent = i === resultIndex;

    if (r.isLink) {
      const className = isCurrent
        ? 'link-search-result link-search-result-current'
        : 'link-search-result';
      decorations.push(Decoration.inline(r.from, r.to, { class: className }));
    } else {
      const className = isCurrent
        ? `${searchResultClass} ${searchResultClass}-current`
        : searchResultClass;
      decorations.push(Decoration.inline(r.from, r.to, { class: className }));
    }
  }

  return {
    decorationsToReturn: DecorationSet.create(doc, decorations),
    results,
  };
}

const searchPluginKey = new PluginKey('iOSSearchAndReplace');

interface SearchOptions {
  searchResultClass: string;
  disableRegex: boolean;
}

interface SearchStorage {
  searchTerm: string;
  results: SearchMatch[];
  lastSearchTerm: string;
  caseSensitive: boolean;
  lastCaseSensitive: boolean;
  resultIndex: number;
  lastResultIndex: number;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getStorage(editor: any): SearchStorage {
  return editor.storage.iOSSearchAndReplace as SearchStorage;
}

export const iOSSearchAndReplace = Extension.create<SearchOptions, SearchStorage>({
  name: 'iOSSearchAndReplace',

  addOptions() {
    return {
      searchResultClass: 'search-result',
      disableRegex: true,
    };
  },

  addStorage() {
    return {
      searchTerm: '',
      results: [],
      lastSearchTerm: '',
      caseSensitive: false,
      lastCaseSensitive: false,
      resultIndex: 0,
      lastResultIndex: 0,
    };
  },

  addCommands() {
    return {
      setSearchTerm:
        (searchTerm: string) =>
        ({ editor }) => {
          getStorage(editor).searchTerm = searchTerm;
          getStorage(editor).resultIndex = 0;
          return false;
        },
      setCaseSensitive:
        (caseSensitive: boolean) =>
        ({ editor }) => {
          getStorage(editor).caseSensitive = caseSensitive;
          return false;
        },
      nextSearchResult:
        () =>
        ({ editor }) => {
          const storage = getStorage(editor);
          const { results, resultIndex } = storage;
          storage.resultIndex = results[resultIndex + 1] ? resultIndex + 1 : 0;
          return false;
        },
      previousSearchResult:
        () =>
        ({ editor }) => {
          const storage = getStorage(editor);
          const { results, resultIndex } = storage;
          storage.resultIndex = results[resultIndex - 1] ? resultIndex - 1 : results.length - 1;
          return false;
        },
      clearSearch:
        () =>
        ({ editor }) => {
          const storage = getStorage(editor);
          storage.searchTerm = '';
          storage.results = [];
          storage.resultIndex = 0;
          return false;
        },
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    const { searchResultClass, disableRegex } = this.options;
    const storage = () => getStorage(editor);

    return [
      new Plugin({
        key: searchPluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply({ doc, docChanged }, oldState) {
            const s = storage();
            const {
              searchTerm,
              lastSearchTerm,
              caseSensitive,
              lastCaseSensitive,
              resultIndex,
              lastResultIndex,
            } = s;

            if (
              !docChanged &&
              lastSearchTerm === searchTerm &&
              lastCaseSensitive === caseSensitive &&
              lastResultIndex === resultIndex
            )
              return oldState;

            s.lastSearchTerm = searchTerm;
            s.lastCaseSensitive = caseSensitive;
            s.lastResultIndex = resultIndex;

            if (!searchTerm) {
              s.results = [];
              postToSwift('searchMatchUpdate', { current: 0, total: 0 });
              return DecorationSet.empty;
            }

            const { decorationsToReturn, results } = processSearches(
              doc,
              getRegexForSearch(searchTerm, disableRegex, caseSensitive),
              searchResultClass,
              resultIndex,
              {
                getTaskDisplayText: getTaskDisplayTextForSearch,
                getNoteDisplayText: getNoteDisplayTextForSearch,
              }
            );

            s.results = results;

            postToSwift('searchMatchUpdate', {
              current: results.length > 0 ? resultIndex + 1 : 0,
              total: results.length,
            });

            return decorationsToReturn;
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ];
  },
});

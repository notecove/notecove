/**
 * Link Resolution Utility
 *
 * Resolves [[uuid]] inter-note links to [[title]] for display.
 * Used when extracting titles and snippets for the notes list.
 */

import { LINK_PATTERN } from './link-extractor.js';
import { isFullUuid } from './uuid-encoding.js';

/**
 * Function type for resolving a note ID to its title.
 * Returns null if the note doesn't exist or is deleted.
 */
export type NoteTitleResolver = (noteId: string) => Promise<string | null>;

/**
 * Function type for batch resolving note IDs to titles.
 * Takes an array of note IDs and returns a Map of noteId → title.
 * Returns null for deleted/non-existent notes.
 */
export type BatchNoteTitleResolver = (noteIds: string[]) => Promise<Map<string, string | null>>;

/**
 * Resolve all [[uuid]] links in text to [[title]].
 *
 * - Replaces each [[uuid]] with [[title]] where title is looked up via resolver
 * - Broken links (deleted/non-existent) become [[deleted note]]
 * - Only resolves one level deep (doesn't recurse into resolved titles)
 *
 * @param text - Text containing [[uuid]] links
 * @param resolver - Function to look up note title by ID
 * @returns Text with links resolved to titles
 */
export async function resolveLinks(text: string, resolver: NoteTitleResolver): Promise<string> {
  // Handle null/undefined input
  if (!text) {
    return '';
  }

  // Find all unique link IDs to resolve
  const regex = new RegExp(LINK_PATTERN.source, 'gi');
  const matches = text.matchAll(regex);
  const linkIds = new Set<string>();

  for (const match of matches) {
    // Only lowercase full UUIDs for consistency - compact UUIDs are case-sensitive
    const rawId = match[1];
    if (!rawId) continue;
    linkIds.add(isFullUuid(rawId) ? rawId.toLowerCase() : rawId);
  }

  if (linkIds.size === 0) {
    return text;
  }

  // Resolve all titles in parallel
  const titleMap = new Map<string, string>();
  await Promise.all(
    Array.from(linkIds).map(async (noteId) => {
      const title = await resolver(noteId);
      titleMap.set(noteId, title ?? 'deleted note');
    })
  );

  // Replace all links with resolved titles
  const result = text.replace(new RegExp(LINK_PATTERN.source, 'gi'), (_match, uuid: string) => {
    // Only lowercase full UUIDs - compact UUIDs are case-sensitive
    const normalizedId = isFullUuid(uuid) ? uuid.toLowerCase() : uuid;
    const title = titleMap.get(normalizedId) ?? 'deleted note';
    return `[[${title}]]`;
  });

  return result;
}

/**
 * Resolve links in text using a pre-fetched title map.
 * This is a synchronous version used by resolveLinksBatched.
 *
 * @param text - Text containing [[uuid]] links
 * @param titleMap - Map of noteId → title (null for deleted notes)
 * @returns Text with links resolved to titles
 */
function resolveLinksFast(text: string, titleMap: Map<string, string | null>): string {
  if (!text) {
    return '';
  }

  const result = text.replace(new RegExp(LINK_PATTERN.source, 'gi'), (_match, uuid: string) => {
    const normalizedId = isFullUuid(uuid) ? uuid.toLowerCase() : uuid;
    const title = titleMap.get(normalizedId) ?? null;
    return `[[${title ?? 'deleted note'}]]`;
  });

  return result;
}

/**
 * Item with optional title and snippet fields for batch resolution.
 */
export interface ResolvableItem {
  title?: string;
  snippet?: string;
  [key: string]: any; // Allow other fields to pass through
}

/**
 * Batch resolve [[uuid]] links in multiple items (e.g., search results).
 *
 * This is more efficient than calling resolveLinks() on each item individually,
 * because it:
 * 1. Collects all unique link IDs from all items
 * 2. Fetches all titles in a single batch query
 * 3. Resolves all items using the cached title map
 *
 * @param items - Array of items with optional title and snippet fields
 * @param batchResolver - Function to batch-fetch titles for multiple note IDs
 * @returns Array of items with resolved links in title and snippet
 */
export async function resolveLinksBatched<T extends ResolvableItem>(
  items: T[],
  batchResolver: BatchNoteTitleResolver
): Promise<T[]> {
  const startTime = Date.now();

  if (items.length === 0) {
    return items;
  }

  // Collect all unique link IDs from all items
  const allLinkIds = new Set<string>();
  const regex = new RegExp(LINK_PATTERN.source, 'gi');

  for (const item of items) {
    // Extract from title
    if (item.title) {
      const matches = item.title.matchAll(regex);
      for (const match of matches) {
        const rawId = match[1];
        if (rawId) {
          allLinkIds.add(isFullUuid(rawId) ? rawId.toLowerCase() : rawId);
        }
      }
    }

    // Extract from snippet
    if (item.snippet) {
      const matches = item.snippet.matchAll(regex);
      for (const match of matches) {
        const rawId = match[1];
        if (rawId) {
          allLinkIds.add(isFullUuid(rawId) ? rawId.toLowerCase() : rawId);
        }
      }
    }
  }

  // If no links found, return items unchanged
  if (allLinkIds.size === 0) {
    console.log(
      `[Link Resolution] No links found in ${items.length} items (${Date.now() - startTime}ms)`
    );
    return items;
  }

  // Batch fetch all titles
  const titleMap = await batchResolver(Array.from(allLinkIds));

  // Resolve all items using the cached title map
  const resolvedItems = items.map((item) => {
    const resolved: T = { ...item };

    if (item.title) {
      resolved.title = resolveLinksFast(item.title, titleMap);
    }

    if (item.snippet) {
      resolved.snippet = resolveLinksFast(item.snippet, titleMap);
    }

    return resolved;
  });

  const elapsed = Date.now() - startTime;
  console.log(
    `[Link Resolution] Resolved ${allLinkIds.size} unique links across ${items.length} items in ${elapsed}ms`
  );

  return resolvedItems;
}

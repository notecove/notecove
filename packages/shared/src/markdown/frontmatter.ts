/**
 * YAML Frontmatter Utilities
 *
 * Extracts and parses YAML frontmatter from markdown content.
 * Format:
 * ---
 * key: value
 * ---
 *
 * Actual content starts here
 */

import * as yaml from 'js-yaml';

/**
 * Frontmatter metadata that can be embedded in markdown
 */
export interface FrontmatterMetadata {
  /** Whether the note is pinned */
  pinned?: boolean;
  /** Unix timestamp in milliseconds when note was created */
  created?: number;
  /** Unix timestamp in milliseconds when note was last modified */
  modified?: number;
  /** Full folder path from root, using / separator (null for root level) */
  folder?: string | null;
}

/**
 * Result of extracting frontmatter from markdown
 */
export interface FrontmatterResult {
  /** The parsed metadata, or null if no frontmatter found */
  metadata: FrontmatterMetadata | null;
  /** The markdown content without the frontmatter */
  content: string;
  /** Whether valid frontmatter was found and parsed */
  hasFrontmatter: boolean;
}

/**
 * Extract YAML frontmatter from markdown content
 *
 * @param markdown The full markdown content (may include frontmatter)
 * @returns Parsed metadata and content without frontmatter
 */
export function extractFrontmatter(markdown: string): FrontmatterResult {
  if (!markdown || typeof markdown !== 'string') {
    return {
      metadata: null,
      content: markdown || '',
      hasFrontmatter: false,
    };
  }

  // Match YAML frontmatter: starts with ---, ends with ---
  // Must be at the very beginning of the document (no leading whitespace/content)
  // The \r?\n? before closing --- handles both empty frontmatter (---\n---) and content (---\nkey: value\n---)
  const frontmatterRegex = /^---\r?\n([\s\S]*?)\r?\n?---\r?\n([\s\S]*)$/;
  const match = markdown.match(frontmatterRegex);

  if (!match) {
    return {
      metadata: null,
      content: markdown,
      hasFrontmatter: false,
    };
  }

  const yamlContent = match[1];
  // Remove leading newlines from content (common to have blank line after frontmatter)
  // Handle both LF (\n) and CRLF (\r\n) line endings
  const contentWithoutFrontmatter = match[2].replace(/^(?:\r?\n)+/, '');

  try {
    // Parse YAML (handle empty frontmatter)
    const parsed =
      yamlContent.trim() === ''
        ? {}
        : // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
          ((yaml.load(yamlContent) as Record<string, unknown> | null) ?? {});

    // Extract and validate known fields
    const metadata: FrontmatterMetadata = {};

    // Pinned (boolean)
    if (typeof parsed.pinned === 'boolean') {
      metadata.pinned = parsed.pinned;
    }

    // Created (number, unix timestamp in milliseconds)
    if (typeof parsed.created === 'number' && Number.isFinite(parsed.created)) {
      metadata.created = parsed.created;
    }

    // Modified (number, unix timestamp in milliseconds)
    if (typeof parsed.modified === 'number' && Number.isFinite(parsed.modified)) {
      metadata.modified = parsed.modified;
    }

    // Folder (string or null)
    if (parsed.folder === null) {
      metadata.folder = null;
    } else if (typeof parsed.folder === 'string') {
      metadata.folder = parsed.folder;
    }

    return {
      metadata,
      content: contentWithoutFrontmatter,
      hasFrontmatter: true,
    };
  } catch (error) {
    // YAML parsing failed - treat as no frontmatter
    console.warn('[Frontmatter] Failed to parse YAML frontmatter:', error);
    return {
      metadata: null,
      content: markdown,
      hasFrontmatter: false,
    };
  }
}

/**
 * Generate YAML frontmatter from metadata
 *
 * @param metadata The metadata to convert to frontmatter
 * @returns YAML frontmatter string (including --- delimiters and trailing newline)
 */
export function generateFrontmatter(metadata: FrontmatterMetadata): string {
  // Only generate frontmatter if there's at least one field
  const hasFields =
    metadata.pinned !== undefined ||
    metadata.created !== undefined ||
    metadata.modified !== undefined ||
    metadata.folder !== undefined;

  if (!hasFields) {
    return '';
  }

  // Build YAML object with only defined fields
  const yamlObj: Record<string, unknown> = {};

  if (metadata.pinned !== undefined) {
    yamlObj.pinned = metadata.pinned;
  }
  if (metadata.created !== undefined) {
    yamlObj.created = metadata.created;
  }
  if (metadata.modified !== undefined) {
    yamlObj.modified = metadata.modified;
  }
  if (metadata.folder !== undefined) {
    yamlObj.folder = metadata.folder;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
    const yamlContent = yaml.dump(yamlObj, {
      indent: 2,
      lineWidth: -1, // Don't wrap long lines
      noRefs: true, // Don't use YAML references
      sortKeys: true, // Sort keys alphabetically for consistency
    });

    return `---\n${yamlContent}---\n`;
  } catch (error) {
    console.error('[Frontmatter] Failed to generate YAML frontmatter:', error);
    return '';
  }
}

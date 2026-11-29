/**
 * Export Service
 *
 * Handles exporting notes to Markdown format.
 * Supports single note, multi-note, and export all operations.
 */

import type { JSONContent } from '@tiptap/core';
import {
  prosemirrorToMarkdown,
  generateNoteFilename,
  extractImageReferences,
  replaceImagePlaceholders,
  type NoteTitleLookup,
  type HeadingTextLookup,
  type ExportProgress,
  type ExportResult,
} from '../utils/markdown-export';
import {
  generateFrontmatter,
  type FrontmatterMetadata,
  extractHeadingsFromProseMirrorDoc,
  collectCitekeys,
  formatBibliography,
  type ReferenceType,
} from '@notecove/shared';

// Types for folder structure
export interface FolderInfo {
  id: string;
  name: string;
  parentId: string | null;
}

interface NoteForExport {
  id: string;
  title: string;
  folderId: string | null;
  sdId?: string;
  content: JSONContent;
  isEmpty: boolean;
  pinned: boolean;
  created: number;
  modified: number;
}

/**
 * Export selected notes to markdown files
 */
export async function exportNotes(
  noteIds: string[],
  noteTitleLookup: NoteTitleLookup,
  onProgress?: (progress: ExportProgress) => void
): Promise<ExportResult | null> {
  // Show folder picker
  const destinationPath = await window.electronAPI.export.selectDirectory();
  if (!destinationPath) {
    return null; // User cancelled
  }

  // Get note data for export
  const notes = (await window.electronAPI.export.getNotesForExport(noteIds)) as NoteForExport[];

  if (notes.length === 0) {
    return {
      success: true,
      exportedCount: 0,
      skippedCount: noteIds.length,
      errors: [],
      destinationPath,
    };
  }

  // Build heading text lookup for resolving heading links
  const headingTextLookup = buildHeadingTextLookup(notes);

  const existingFilenames = new Set<string>();
  const errors: string[] = [];
  let exportedCount = 0;
  let skippedCount = 0;

  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    if (!note) continue;

    // Report progress
    onProgress?.({
      current: i + 1,
      total: notes.length,
      currentNoteName: note.title,
    });

    // Skip empty notes
    if (note.isEmpty) {
      skippedCount++;
      continue;
    }

    try {
      // Get folder path for frontmatter
      const folderPath = await window.electronAPI.export.getFolderPath(note.folderId);

      // Build frontmatter metadata
      const frontmatterMetadata: FrontmatterMetadata = {
        pinned: note.pinned,
        created: note.created,
        modified: note.modified,
        folder: folderPath,
      };

      // Convert to markdown (with image placeholders)
      let markdown = prosemirrorToMarkdown(note.content, noteTitleLookup, headingTextLookup);

      // Append bibliography for any @citekeys found in the note
      if (note.sdId) {
        const citekeys = collectCitekeys(note.content);
        if (citekeys.length > 0) {
          const [allRefs, bibSettings] = await Promise.all([
            window.electronAPI.reference.listBySD(note.sdId),
            window.electronAPI.bibtex.getSettings(note.sdId),
          ]);
          const citationStyle = (bibSettings.citationStyle ?? 'apa') as Parameters<
            typeof formatBibliography
          >[1];
          const cited = citekeys
            .map((k) => allRefs.find((r) => r.citekey === k && !r.deleted))
            .filter((r): r is NonNullable<typeof r> => r !== undefined)
            .map((r) => ({
              ...r,
              type: r.type as ReferenceType,
              authors: (() => {
                try {
                  return JSON.parse(r.authorsJson) as string[];
                } catch {
                  return [];
                }
              })(),
              tags: (() => {
                try {
                  return JSON.parse(r.tagsJson) as string[];
                } catch {
                  return [];
                }
              })(),
            }));
          markdown += formatBibliography(cited, citationStyle);
        }
      }

      // Extract image references
      const imageRefs = extractImageReferences(note.content);

      // Generate filename (without extension for now)
      const filename = generateNoteFilename(note.title, existingFilenames);
      const baseFilename = filename.replace(/\.md$/, '');

      // If note has images, copy them to attachments folder
      const imageExtensions = new Map<string, string>();
      const usedFilenames = new Set<string>();

      if (imageRefs.length > 0 && note.sdId) {
        const attachmentsFolderName = `${baseFilename}_attachments`;
        const attachmentsPath = `${destinationPath}/${attachmentsFolderName}`;

        for (const ref of imageRefs) {
          // Build media reference string
          let mediaRef: string;
          if (ref.itemType && ref.itemId !== undefined && ref.attachmentId !== undefined) {
            // New attachment format (base32 or ordinal)
            const itemTypeStr = ref.itemType === 'note' ? 'notes' : 'tasks';
            mediaRef = `${itemTypeStr}_${ref.itemId}_${ref.attachmentId}`;
          } else if (ref.imageId) {
            // Legacy hash-based format
            mediaRef = ref.imageId;
          } else {
            console.warn('[Export] Invalid image reference (missing required fields)');
            continue;
          }

          // Determine export filename
          // Use original filename if available, otherwise use media reference
          let exportBaseFilename: string;

          // For new format, we need to check metadata
          // For now, use a placeholder and we'll get the actual filename from the copy result
          if (ref.itemType) {
            exportBaseFilename = `image_${ref.attachmentId}`;
          } else {
            exportBaseFilename = mediaRef;
          }

          // Sanitize filename (remove invalid characters)
          // eslint-disable-next-line no-control-regex
          exportBaseFilename = exportBaseFilename.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');

          // Handle duplicate filenames
          let uniqueFilename = exportBaseFilename;
          let counter = 2;
          while (usedFilenames.has(uniqueFilename.toLowerCase())) {
            uniqueFilename = `${exportBaseFilename} (${counter})`;
            counter++;
          }
          usedFilenames.add(uniqueFilename.toLowerCase());

          // Build destination path (without extension - handler will add it)
          const destImagePath = `${attachmentsPath}/${uniqueFilename}`;

          // Copy the file
          const result = await window.electronAPI.export.copyImageFile(
            note.sdId,
            mediaRef,
            destImagePath
          );

          if (result.success && result.extension) {
            imageExtensions.set(mediaRef, result.extension);
          } else {
            // Log warning but continue - missing images shouldn't break export
            console.warn(`[Export] Failed to copy image ${mediaRef}: ${result.error}`);
            errors.push(
              `Warning: Image "${ref.alt || mediaRef}" not found for note "${note.title}"`
            );
          }
        }

        // Replace placeholders with actual paths
        markdown = replaceImagePlaceholders(markdown, attachmentsFolderName, imageExtensions);
      }

      // Prepend YAML frontmatter
      const frontmatter = generateFrontmatter(frontmatterMetadata);
      const markdownWithFrontmatter = frontmatter + markdown;

      // Write markdown file
      const filePath = `${destinationPath}/${filename}`;
      const result = await window.electronAPI.export.writeFile(filePath, markdownWithFrontmatter);
      if (result.success) {
        exportedCount++;
      } else {
        errors.push(`Failed to write "${note.title}": ${result.error}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`Error exporting "${note.title}": ${message}`);
    }
  }

  // Show completion message
  await window.electronAPI.export.showCompletionMessage(
    exportedCount,
    skippedCount,
    destinationPath,
    errors
  );

  return {
    success: errors.length === 0,
    exportedCount,
    skippedCount,
    errors,
    destinationPath,
  };
}

/**
 * Export all notes from an SD with folder structure
 */
export async function exportAllNotes(
  _sdId: string,
  folders: FolderInfo[],
  allNotes: { id: string; folderId: string | null; deleted: boolean }[],
  noteTitleLookup: NoteTitleLookup,
  onProgress?: (progress: ExportProgress) => void
): Promise<ExportResult | null> {
  // Show folder picker
  const destinationPath = await window.electronAPI.export.selectDirectory();
  if (!destinationPath) {
    return null; // User cancelled
  }

  // Filter out deleted notes and notes in Recently Deleted folder
  const recentlyDeletedFolderId = '__recently_deleted__';
  const notesToExport = allNotes.filter(
    (note) => !note.deleted && note.folderId !== recentlyDeletedFolderId
  );

  if (notesToExport.length === 0) {
    await window.electronAPI.export.showCompletionMessage(0, 0, destinationPath, []);
    return {
      success: true,
      exportedCount: 0,
      skippedCount: 0,
      errors: [],
      destinationPath,
    };
  }

  // Build folder path map (folderId -> relative path)
  const folderPaths = buildFolderPaths(folders);

  // Create all necessary directories
  const uniquePaths = new Set<string>();
  for (const note of notesToExport) {
    if (note.folderId && folderPaths.has(note.folderId)) {
      const path = folderPaths.get(note.folderId);
      if (path !== undefined) {
        uniquePaths.add(path);
      }
    }
  }

  for (const relativePath of uniquePaths) {
    const fullPath = `${destinationPath}/${relativePath}`;
    await window.electronAPI.export.createDirectory(fullPath);
  }

  // Get note data for export
  const noteIds = notesToExport.map((n) => n.id);
  const notes = (await window.electronAPI.export.getNotesForExport(noteIds)) as NoteForExport[];

  // Build heading text lookup for resolving heading links
  const headingTextLookup = buildHeadingTextLookup(notes);

  // Track filenames per directory to handle collisions
  const filenamesByDir = new Map<string, Set<string>>();

  const errors: string[] = [];
  let exportedCount = 0;
  let skippedCount = 0;

  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    if (!note) continue;

    // Report progress
    onProgress?.({
      current: i + 1,
      total: notes.length,
      currentNoteName: note.title,
    });

    // Skip empty notes
    if (note.isEmpty) {
      skippedCount++;
      continue;
    }

    try {
      // Determine target directory
      let targetDir = destinationPath;
      if (note.folderId && folderPaths.has(note.folderId)) {
        targetDir = `${destinationPath}/${folderPaths.get(note.folderId)}`;
      }

      // Get or create filename set for this directory
      if (!filenamesByDir.has(targetDir)) {
        filenamesByDir.set(targetDir, new Set<string>());
      }
      const existingFilenames = filenamesByDir.get(targetDir) ?? new Set<string>();

      // Get folder path for frontmatter
      const folderPath = await window.electronAPI.export.getFolderPath(note.folderId);

      // Build frontmatter metadata
      const frontmatterMetadata: FrontmatterMetadata = {
        pinned: note.pinned,
        created: note.created,
        modified: note.modified,
        folder: folderPath,
      };

      // Convert to markdown (with image placeholders)
      let markdown = prosemirrorToMarkdown(note.content, noteTitleLookup, headingTextLookup);

      // Append bibliography for any @citekeys found in the note
      if (note.sdId) {
        const citekeys = collectCitekeys(note.content);
        if (citekeys.length > 0) {
          const [allRefs, bibSettings] = await Promise.all([
            window.electronAPI.reference.listBySD(note.sdId),
            window.electronAPI.bibtex.getSettings(note.sdId),
          ]);
          const citationStyle = (bibSettings.citationStyle ?? 'apa') as Parameters<
            typeof formatBibliography
          >[1];
          const cited = citekeys
            .map((k) => allRefs.find((r) => r.citekey === k && !r.deleted))
            .filter((r): r is NonNullable<typeof r> => r !== undefined)
            .map((r) => ({
              ...r,
              type: r.type as ReferenceType,
              authors: (() => {
                try {
                  return JSON.parse(r.authorsJson) as string[];
                } catch {
                  return [];
                }
              })(),
              tags: (() => {
                try {
                  return JSON.parse(r.tagsJson) as string[];
                } catch {
                  return [];
                }
              })(),
            }));
          markdown += formatBibliography(cited, citationStyle);
        }
      }

      // Extract image references
      const imageRefs = extractImageReferences(note.content);

      // Generate filename
      const filename = generateNoteFilename(note.title, existingFilenames);
      const baseFilename = filename.replace(/\.md$/, '');

      // If note has images, copy them to attachments folder
      const imageExtensions = new Map<string, string>();
      if (imageRefs.length > 0 && note.sdId) {
        const attachmentsFolderName = `${baseFilename}_attachments`;
        const attachmentsPath = `${targetDir}/${attachmentsFolderName}`;

        // Copy each image
        for (const ref of imageRefs) {
          // Build media reference string (supports both new and legacy formats)
          let mediaRef: string;
          if (ref.itemType && ref.itemId !== undefined && ref.attachmentId !== undefined) {
            // New attachment format (base32 or ordinal)
            const itemTypeStr = ref.itemType === 'note' ? 'notes' : 'tasks';
            mediaRef = `${itemTypeStr}_${ref.itemId}_${ref.attachmentId}`;
          } else if (ref.imageId) {
            // Legacy hash-based format
            mediaRef = ref.imageId;
          } else {
            console.warn('[Export] Invalid image reference (missing required fields)');
            continue;
          }

          const destImagePath = `${attachmentsPath}/${mediaRef}`;
          const result = await window.electronAPI.export.copyImageFile(
            note.sdId,
            mediaRef,
            destImagePath
          );

          if (result.success && result.extension) {
            imageExtensions.set(mediaRef, result.extension);
          } else if (!result.success) {
            // Log warning but continue - missing images shouldn't break export
            console.warn(`[Export] Failed to copy image ${mediaRef}: ${result.error}`);
            errors.push(
              `Warning: Image "${ref.alt || mediaRef}" not found for note "${note.title}"`
            );
          }
        }

        // Replace placeholders with actual paths
        markdown = replaceImagePlaceholders(markdown, attachmentsFolderName, imageExtensions);
      }

      // Prepend YAML frontmatter
      const frontmatter = generateFrontmatter(frontmatterMetadata);
      const markdownWithFrontmatter = frontmatter + markdown;

      // Write markdown file
      const filePath = `${targetDir}/${filename}`;
      const result = await window.electronAPI.export.writeFile(filePath, markdownWithFrontmatter);
      if (result.success) {
        exportedCount++;
      } else {
        errors.push(`Failed to write "${note.title}": ${result.error}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`Error exporting "${note.title}": ${message}`);
    }
  }

  // Show completion message
  await window.electronAPI.export.showCompletionMessage(
    exportedCount,
    skippedCount,
    destinationPath,
    errors
  );

  return {
    success: errors.length === 0,
    exportedCount,
    skippedCount,
    errors,
    destinationPath,
  };
}

/**
 * Build a map of folder ID -> relative path
 */
function buildFolderPaths(folders: FolderInfo[]): Map<string, string> {
  const folderMap = new Map<string, FolderInfo>();
  for (const folder of folders) {
    folderMap.set(folder.id, folder);
  }

  const paths = new Map<string, string>();

  function getPath(folderId: string, visited?: Set<string>): string {
    const cachedPath = paths.get(folderId);
    if (cachedPath !== undefined) {
      return cachedPath;
    }

    const folder = folderMap.get(folderId);
    if (!folder) {
      return '';
    }

    // Sanitize folder name for filesystem
    const safeName = folder.name.replace(/[<>:"/\\|?*]/g, '_');

    if (folder.parentId && folderMap.has(folder.parentId)) {
      const ancestors = visited ?? new Set<string>();
      if (ancestors.has(folder.parentId)) {
        // Cycle detected — treat as root
        paths.set(folderId, safeName);
        return safeName;
      }
      ancestors.add(folderId);
      const parentPath = getPath(folder.parentId, ancestors);
      const fullPath = parentPath ? `${parentPath}/${safeName}` : safeName;
      paths.set(folderId, fullPath);
      return fullPath;
    }

    paths.set(folderId, safeName);
    return safeName;
  }

  // Build paths for all folders
  for (const folder of folders) {
    getPath(folder.id);
  }

  return paths;
}

/**
 * Build a note title lookup function from a list of notes
 */
export function buildNoteTitleLookup(notes: { id: string; title: string }[]): NoteTitleLookup {
  const titleMap = new Map<string, string>();
  for (const note of notes) {
    titleMap.set(note.id.toLowerCase(), note.title);
  }

  return (noteId: string) => titleMap.get(noteId.toLowerCase());
}

/**
 * Build a heading text lookup function from a list of notes with content
 */
function buildHeadingTextLookup(notes: { id: string; content: JSONContent }[]): HeadingTextLookup {
  // Build a map: noteId -> (headingId -> headingText)
  const headingsMap = new Map<string, Map<string, string>>();

  for (const note of notes) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const headings = extractHeadingsFromProseMirrorDoc(note.content as any);
    const headingTextMap = new Map<string, string>();

    for (const heading of headings) {
      if (heading.id) {
        headingTextMap.set(heading.id, heading.text);
      }
    }

    if (headingTextMap.size > 0) {
      headingsMap.set(note.id.toLowerCase(), headingTextMap);
    }
  }

  return (noteId: string, headingId: string) => {
    const noteHeadings = headingsMap.get(noteId.toLowerCase());
    return noteHeadings?.get(headingId);
  };
}

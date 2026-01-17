/**
 * Import Service
 *
 * Orchestrates the import of markdown files and folders into NoteCove.
 */

/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-argument */
/* eslint-disable @typescript-eslint/no-redundant-type-constituents */

import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import * as Y from 'yjs';
import type { Database } from '@notecove/shared';
import {
  markdownToProsemirrorWithMetadata,
  prosemirrorJsonToYXmlFragment,
  extractImageReferences,
  resolveImportImages,
  liftImagesToBlockLevel,
  convertLinksToImportMarkers,
  resolveImportLinkMarkers,
  processWikilinks,
  resolveWikilinkMarkers,
  extractTags,
  ImageStorage,
  SyncDirectoryStructure,
  generateBase32Id,
  type FileSystemAdapter,
  type ProseMirrorNode,
} from '@notecove/shared';
import type { CRDTManager } from '../crdt';
import type { ScanResult, ScannedFile, ImportOptions, ImportProgress, ImportResult } from './types';
import { scanPath, getUniqueFolderPaths } from './file-scanner';

/**
 * Node.js implementation of FileSystemAdapter for ImageStorage
 */
class NodeFsAdapter implements FileSystemAdapter {
  async exists(filepath: string): Promise<boolean> {
    try {
      await fs.access(filepath);
      return true;
    } catch {
      return false;
    }
  }

  async mkdir(dirpath: string): Promise<void> {
    await fs.mkdir(dirpath, { recursive: true });
  }

  async readFile(filepath: string): Promise<Uint8Array> {
    const buffer = await fs.readFile(filepath);
    return new Uint8Array(buffer);
  }

  async writeFile(filepath: string, data: Uint8Array): Promise<void> {
    await fs.writeFile(filepath, data);
  }

  async appendFile(filepath: string, data: Uint8Array): Promise<void> {
    await fs.appendFile(filepath, data);
  }

  async deleteFile(filepath: string): Promise<void> {
    await fs.unlink(filepath);
  }

  async listFiles(dirpath: string): Promise<string[]> {
    const entries = await fs.readdir(dirpath);
    return entries;
  }

  joinPath(...segments: string[]): string {
    return path.join(...segments);
  }

  basename(filepath: string): string {
    return path.basename(filepath);
  }

  async stat(filepath: string): Promise<{ size: number; mtimeMs: number; ctimeMs: number }> {
    const stats = await fs.stat(filepath);
    return {
      size: stats.size,
      mtimeMs: stats.mtimeMs,
      ctimeMs: stats.ctimeMs,
    };
  }
}

/**
 * Callback for progress updates
 */
export type ProgressCallback = (progress: ImportProgress) => void;

/**
 * Callback for broadcasting events
 */
export type BroadcastCallback = (channel: string, ...args: unknown[]) => void;

/**
 * Import Service - handles markdown import operations
 */
export class ImportService {
  private cancelled = false;
  private progressCallback: ProgressCallback | undefined;
  private progress: ImportProgress;

  constructor(
    private crdtManager: CRDTManager,
    private database: Database,
    private broadcastCallback?: BroadcastCallback
  ) {
    this.progress = this.createInitialProgress();
  }

  /**
   * Import markdown files from a source path
   */
  async importFromPath(
    sourcePath: string,
    options: ImportOptions,
    onProgress?: ProgressCallback
  ): Promise<ImportResult> {
    this.cancelled = false;
    this.progressCallback = onProgress;
    this.progress = this.createInitialProgress();

    try {
      // Phase 1: Scan source
      this.updateProgress({ phase: 'scanning' });
      const scanResult = await scanPath(sourcePath);

      this.progress.totalFiles = scanResult.totalFiles;
      this.updateProgress({});

      if (scanResult.totalFiles === 0) {
        return this.buildResult(true);
      }

      // Phase 2: Create folders (if preserving hierarchy)
      const pathToFolderId = new Map<string, string>();
      if (options.folderMode !== 'flatten') {
        this.updateProgress({ phase: 'folders' });
        await this.createFolders(scanResult, options, pathToFolderId);
      }

      // Phase 3a: Pre-assign note IDs for inter-note link resolution
      // This allows links between notes to be resolved during creation
      const pathToNoteId = new Map<string, string>();
      for (const file of scanResult.files) {
        const noteId = generateBase32Id();
        pathToNoteId.set(file.relativePath, noteId);
        // Also add without extension for convenience
        if (file.relativePath.endsWith('.md')) {
          pathToNoteId.set(file.relativePath.slice(0, -3), noteId);
        }
      }
      console.log(`[Import] Pre-assigned ${pathToNoteId.size / 2} note IDs for link resolution`);

      // Phase 3b: Create notes with resolved links
      this.updateProgress({ phase: 'notes' });
      const noteIds: string[] = [];
      const titleToNoteId = new Map<string, string>();

      for (const file of scanResult.files) {
        // Check cancellation (can be set asynchronously via cancel() method)
        if (this.cancelled) {
          return this.cancelledResult();
        }

        try {
          this.updateProgress({ currentFile: file.name });

          // Get the pre-assigned note ID
          const noteId = pathToNoteId.get(file.relativePath)!;
          const result = await this.createNote(file, options, pathToFolderId, pathToNoteId, noteId);

          if (result.created) {
            noteIds.push(noteId);
            this.progress.notesCreated++;
            // Build title to note ID map for wikilink resolution
            if (result.title) {
              titleToNoteId.set(result.title.toLowerCase(), noteId);
            }
          } else {
            this.progress.notesSkipped++;
          }

          this.progress.processedFiles++;
          this.updateProgress({});
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.error(`[Import] Failed to import ${file.relativePath}:`, message);
          this.progress.errors.push({
            type: 'file',
            item: file.relativePath || file.name,
            message,
          });
        }
      }

      // Phase 3c: Resolve wikilinks (second pass)
      if (titleToNoteId.size > 0 && noteIds.length > 0) {
        console.log(`[Import] Resolving wikilinks across ${noteIds.length} notes...`);
        this.updateProgress({ phase: 'resolving-links' });

        // Extract all wikilink titles from imported notes to search database for existing notes
        const wikilinkTitles = new Set<string>();
        const titleMarkerPattern = /\[\[__import_title__:([^\]#]+)(?:#[^\]]+)?\]\]/g;

        for (const noteId of noteIds) {
          if (!noteId) continue;
          const noteDoc = this.crdtManager.getNoteDoc(noteId);
          if (!noteDoc) continue;

          const prosemirrorJson = this.yFragmentToProsemirrorJson(noteDoc.content);
          const contentText = this.extractPlainText(prosemirrorJson);

          // Extract all wikilink titles from this note's content
          let match;
          while ((match = titleMarkerPattern.exec(contentText)) !== null) {
            const title = match[1]?.trim().toLowerCase();
            if (title) {
              wikilinkTitles.add(title);
            }
          }
        }

        // Search database for existing notes with matching titles
        if (wikilinkTitles.size > 0) {
          console.log(`[Import] Searching database for ${wikilinkTitles.size} wikilink targets...`);
          const allNotes = await this.database.getNotesBySd(options.sdId);

          for (const note of allNotes) {
            const normalizedTitle = note.title?.toLowerCase();
            if (normalizedTitle && wikilinkTitles.has(normalizedTitle)) {
              // Don't override notes from import batch
              if (!titleToNoteId.has(normalizedTitle)) {
                titleToNoteId.set(normalizedTitle, note.id);
              }
            }
          }
        }

        for (let i = 0; i < noteIds.length; i++) {
          const noteId = noteIds[i];
          if (!noteId) continue;

          // Check cancellation
          // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
          if (this.cancelled) {
            return this.cancelledResult();
          }

          try {
            const noteDoc = this.crdtManager.getNoteDoc(noteId);
            if (!noteDoc) continue;

            // Convert CRDT content to ProseMirror JSON
            const fragment = noteDoc.content;
            const prosemirrorJson = this.yFragmentToProsemirrorJson(fragment);

            // Check if this note has any wikilink markers to resolve
            const contentText = this.extractPlainText(prosemirrorJson);
            if (!contentText.includes('[[__import_title__:')) {
              continue; // No wikilinks to resolve in this note
            }

            // Create a function to load other notes' content for heading resolution
            const getNoteContent = (targetNoteId: string): ProseMirrorNode | null => {
              const targetDoc = this.crdtManager.getNoteDoc(targetNoteId);
              if (!targetDoc) return null;
              return this.yFragmentToProsemirrorJson(targetDoc.content);
            };

            // Resolve wikilinks
            resolveWikilinkMarkers(prosemirrorJson, titleToNoteId, getNoteContent);

            // Update the CRDT with resolved content
            fragment.delete(0, fragment.length);
            prosemirrorJsonToYXmlFragment(prosemirrorJson, fragment);

            // Update database cache with new content
            const newContentText = this.extractPlainText(prosemirrorJson);
            const newContentPreview = newContentText.substring(0, 200);

            // Get existing note data to update it
            const existingNote = await this.database.getNote(noteId);
            if (existingNote) {
              await this.database.upsertNote({
                ...existingNote,
                contentText: newContentText,
                contentPreview: newContentPreview,
                modified: Date.now(),
              });
            }

            console.log(`[Import] Resolved wikilinks for note ${i + 1}/${noteIds.length}`);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.warn(`[Import] Failed to resolve wikilinks for note ${noteId}:`, message);
          }
        }

        console.log(`[Import] Wikilink resolution complete`);
      }

      // Complete
      this.updateProgress({ phase: 'complete' });

      return this.buildResult(true, noteIds);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[Import] Import failed:', message);
      this.updateProgress({ phase: 'error' });
      return {
        success: false,
        error: message,
        notesCreated: this.progress.notesCreated,
        foldersCreated: this.progress.foldersCreated,
        skipped: this.progress.notesSkipped,
        errors: this.progress.errors,
        noteIds: [],
        folderIds: [],
      };
    }
  }

  /**
   * Cancel the current import operation
   */
  cancel(): void {
    this.cancelled = true;
    console.log('[Import] Cancellation requested');
  }

  /**
   * Create folder structure for import
   */
  private async createFolders(
    scanResult: ScanResult,
    options: ImportOptions,
    pathToFolderId: Map<string, string>
  ): Promise<void> {
    // Get unique folder paths in creation order (parent before child)
    const folderPaths = getUniqueFolderPaths(scanResult.files);

    if (folderPaths.length === 0 && options.folderMode !== 'container') {
      return;
    }

    // Determine the base folder ID
    let baseFolderId: string | null = options.targetFolderId;

    // If container mode, create the container folder first
    if (options.folderMode === 'container') {
      const containerName = options.containerName ?? path.basename(scanResult.rootPath);
      baseFolderId = await this.createFolder(options.sdId, options.targetFolderId, containerName);
      pathToFolderId.set('', baseFolderId);
      this.progress.foldersCreated++;
    }

    // Create nested folders
    for (const folderPath of folderPaths) {
      if (this.cancelled) return;

      const folderName = path.basename(folderPath);
      const parentPath = path.dirname(folderPath);
      const parentFolderId =
        parentPath === '.' ? baseFolderId : (pathToFolderId.get(parentPath) ?? baseFolderId);

      const folderId = await this.createFolder(options.sdId, parentFolderId, folderName);
      pathToFolderId.set(folderPath, folderId);
      this.progress.foldersCreated++;
    }
  }

  /**
   * Create a single folder, handling duplicates
   */
  private async createFolder(sdId: string, parentId: string | null, name: string): Promise<string> {
    const folderTree = await this.crdtManager.loadFolderTree(sdId);

    // Get siblings to check for duplicates
    const siblings =
      parentId === null ? folderTree.getRootFolders() : folderTree.getChildFolders(parentId);
    const existingNames = new Set(siblings.map((f) => f.name.toLowerCase()));

    // Find unique name
    let uniqueName = name;
    let counter = 1;
    while (existingNames.has(uniqueName.toLowerCase())) {
      uniqueName = `${name} (${counter})`;
      counter++;
    }

    // Calculate order (alphabetical position among siblings)
    const sortedSiblings = [...siblings].sort((a, b) =>
      a.name.toLowerCase().localeCompare(b.name.toLowerCase())
    );
    let order = 0;
    for (const sibling of sortedSiblings) {
      if (uniqueName.toLowerCase().localeCompare(sibling.name.toLowerCase()) > 0) {
        order = sibling.order + 1;
      }
    }

    // Create folder in CRDT
    const folderId = generateBase32Id();
    folderTree.createFolder({
      id: folderId,
      name: uniqueName,
      parentId,
      sdId,
      order,
      deleted: false,
    });

    // Cache in database
    await this.database.upsertFolder({
      id: folderId,
      name: uniqueName,
      sdId,
      parentId,
      order,
      deleted: false,
    });

    // Broadcast folder creation
    if (this.broadcastCallback) {
      this.broadcastCallback('folder:updated', { sdId, operation: 'create', folderId });
    }

    console.log(`[Import] Created folder: ${uniqueName} (${folderId})`);
    return folderId;
  }

  /**
   * Create a note from a markdown file
   * @returns true if note was created, false if skipped
   */
  private async createNote(
    file: ScannedFile,
    options: ImportOptions,
    pathToFolderId: Map<string, string>,
    pathToNoteId: Map<string, string>,
    noteId: string
  ): Promise<{ created: boolean; title: string }> {
    // Determine target folder
    let folderId: string | null = options.targetFolderId;

    if (options.folderMode === 'container') {
      // Use container folder or subfolder
      folderId = pathToFolderId.get(file.parentPath) ?? pathToFolderId.get('') ?? folderId;
    } else if (options.folderMode === 'preserve' && file.parentPath) {
      // Use matching subfolder
      folderId = pathToFolderId.get(file.parentPath) ?? folderId;
    }

    // Check for duplicates by title
    const markdown = await fs.readFile(file.absolutePath, 'utf-8');
    const { doc: prosemirrorJson, metadata } = markdownToProsemirrorWithMetadata(markdown);

    // Extract title from first heading or use filename
    let title = file.name;
    if (prosemirrorJson.content && prosemirrorJson.content.length > 0) {
      const firstNode = prosemirrorJson.content[0];
      if (firstNode?.type === 'heading' && firstNode.content && firstNode.content.length > 0) {
        const textContent = firstNode.content.map((n: { text?: string }) => n.text ?? '').join('');
        if (textContent.trim()) {
          title = textContent.trim();
        }
      }
    }

    // Check for duplicate titles in target folder
    if (options.duplicateHandling === 'skip') {
      const existingNotes = await this.database.getNotesByFolder(folderId);
      const existingTitles = new Set(existingNotes.map((n) => n.title.toLowerCase()));
      if (existingTitles.has(title.toLowerCase())) {
        console.log(`[Import] Skipping duplicate: ${title}`);
        return { created: false, title };
      }
    }

    if (options.duplicateHandling === 'rename') {
      const existingNotes = await this.database.getNotesByFolder(folderId);
      const existingTitles = new Set(existingNotes.map((n) => n.title.toLowerCase()));
      let uniqueTitle = title;
      let counter = 1;
      while (existingTitles.has(uniqueTitle.toLowerCase())) {
        uniqueTitle = `${title} (${counter})`;
        counter++;
      }
      title = uniqueTitle;
    }

    // Process wikilinks: convert [[Note Title]] to [[__import_title__:Note Title]]
    processWikilinks(prosemirrorJson);

    // Process images in the markdown
    const imageMap = await this.importImages(
      prosemirrorJson,
      file.absolutePath,
      options.sdId,
      noteId
    );

    // Resolve import images to notecoveImage nodes (or text placeholders)
    resolveImportImages(prosemirrorJson, imageMap);

    // Lift images from inline to block level
    liftImagesToBlockLevel(prosemirrorJson);

    // Convert inter-note links to import markers, then resolve them
    convertLinksToImportMarkers(prosemirrorJson);
    resolveImportLinkMarkers(prosemirrorJson, pathToNoteId);

    const now = Date.now();

    // Load note (creates empty CRDT document)
    await this.crdtManager.loadNote(noteId, options.sdId);

    // Get NoteDoc and initialize
    const noteDoc = this.crdtManager.getNoteDoc(noteId);
    if (!noteDoc) {
      throw new Error(`Failed to create NoteDoc for ${noteId}`);
    }

    // Apply frontmatter metadata if present
    // Folder: if specified in frontmatter with an actual path, use it
    // Otherwise, use the import target folder selected by the user
    let finalFolderId = folderId;
    if (metadata?.folder && metadata.folder !== null) {
      // Find or create folder path from frontmatter
      finalFolderId = await this.resolveFolderPath(metadata.folder, options.sdId);
    }
    // If frontmatter.folder is null or undefined, use the provided folderId (user's selection)

    // Initialize metadata
    noteDoc.initializeNote({
      id: noteId,
      created: metadata?.created ?? file.modifiedAt ?? now,
      modified: metadata?.modified ?? now,
      sdId: options.sdId,
      folderId: finalFolderId,
      deleted: false,
      pinned: metadata?.pinned ?? false,
      // Task fields (not a task by default)
      isTask: false,
      projectId: null,
      stateId: null,
      priority: null,
      typeId: null,
      color: null,
      parentTaskId: null,
      boardPositions: null,
    });

    // Populate content from markdown
    const content = noteDoc.content;
    prosemirrorJsonToYXmlFragment(prosemirrorJson, content);

    // Extract content text for search
    const contentText = this.extractPlainText(prosemirrorJson);
    const contentPreview = contentText.substring(0, 200);

    // Cache in database
    await this.database.upsertNote({
      id: noteId,
      title,
      sdId: options.sdId,
      folderId,
      created: file.modifiedAt || now,
      modified: now,
      deleted: false,
      pinned: false,
      contentPreview,
      contentText,
    });

    // Extract and index tags
    try {
      const tags = extractTags(contentText);
      if (tags.length > 0) {
        console.log(`[Import] Extracted ${tags.length} tags from note ${noteId}:`, tags);

        for (const tagName of tags) {
          let tag = await this.database.getTagByName(tagName);
          if (!tag) {
            console.log(`[Import] Creating new tag: ${tagName}`);
            tag = await this.database.createTag(tagName);
          }
          await this.database.addTagToNote(noteId, tag.id);
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[Import] Failed to index tags for note ${noteId}:`, message);
    }

    // Broadcast note creation
    if (this.broadcastCallback) {
      this.broadcastCallback('note:created', { sdId: options.sdId, noteId, folderId });
    }

    console.log(`[Import] Created note: ${title} (${noteId}) with ${imageMap.size} images`);
    return { created: true, title };
  }

  /**
   * Import images referenced in the markdown content
   * Returns a map from original src to { imageId, sdId }
   * Note: imageId format is now "notes_{noteId}_{ordinal}" for co-located attachments
   */
  private async importImages(
    prosemirrorJson: { type: string; content?: unknown[] },
    markdownFilePath: string,
    sdId: string,
    noteId: string
  ): Promise<Map<string, { imageId: string; sdId: string }>> {
    const imageMap = new Map<string, { imageId: string; sdId: string }>();

    // Extract image references
    const imageRefs = extractImageReferences(
      prosemirrorJson as Parameters<typeof extractImageReferences>[0]
    );

    if (imageRefs.length === 0) {
      return imageMap;
    }

    // Get SD info for ImageStorage
    const sd = await this.database.getStorageDir(sdId);
    if (!sd) {
      console.warn(`[Import] Storage directory ${sdId} not found, skipping image import`);
      return imageMap;
    }

    // Create ImageStorage instance
    const fsAdapter = new NodeFsAdapter();
    const sdStructure = new SyncDirectoryStructure(fsAdapter, {
      id: sdId,
      path: sd.path,
      label: sd.name,
    });
    const imageStorage = new ImageStorage(fsAdapter, sdStructure);

    // Get the directory containing the markdown file
    const markdownDir = path.dirname(markdownFilePath);

    let ordinal = 0;

    for (const ref of imageRefs) {
      try {
        // Skip external URLs (http://, https://, data:)
        if (
          ref.src.startsWith('http://') ||
          ref.src.startsWith('https://') ||
          ref.src.startsWith('data:')
        ) {
          console.log(`[Import] Skipping external image: ${ref.src}`);
          continue;
        }

        // Decode URL-encoded paths (e.g., "Note%20Title" -> "Note Title")
        const decodedSrc = decodeURIComponent(ref.src);

        // Resolve relative path to absolute path
        const imagePath = path.isAbsolute(decodedSrc)
          ? decodedSrc
          : path.resolve(markdownDir, decodedSrc);

        // Check if file exists
        try {
          await fs.access(imagePath);
        } catch {
          console.warn(`[Import] Image not found: ${imagePath}`);
          continue;
        }

        // Read image file
        const imageData = await fs.readFile(imagePath);

        // Determine MIME type from extension
        const ext = path.extname(imagePath).slice(1).toLowerCase();
        const mimeType = ImageStorage.getMimeTypeFromExtension(ext);

        if (!mimeType) {
          console.warn(`[Import] Unsupported image type: ${ext} (${imagePath})`);
          continue;
        }

        const originalFilename = path.basename(imagePath);

        // Save as attachment (co-located with note)
        await imageStorage.saveAttachment('note', noteId, ordinal, new Uint8Array(imageData), {
          filename: originalFilename,
          mimeType,
          size: imageData.length,
          created: Date.now(),
        });

        // Create reference ID in new format: notes_{noteId}_{ordinal}
        const imageId = `notes_${noteId}_${ordinal}`;

        // Track the mapping
        imageMap.set(ref.src, { imageId, sdId });

        console.log(`[Import] Imported image: ${originalFilename} -> ${imageId}`);

        ordinal++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[Import] Failed to import image ${ref.src}:`, message);
      }
    }

    return imageMap;
  }

  /**
   * Resolve a folder path from frontmatter to a folder ID
   * Creates folders as needed to match the path
   *
   * @param folderPath Full folder path like "/Work/Projects/NoteCove"
   * @param sdId Storage directory ID
   * @returns Folder ID of the final folder in the path
   */
  private async resolveFolderPath(folderPath: string, sdId: string): Promise<string | null> {
    if (!folderPath || folderPath === '/') {
      return null; // Root level
    }

    // Parse the path - split by / and filter out empty parts
    const parts = folderPath.split('/').filter((p) => p.length > 0);

    if (parts.length === 0) {
      return null;
    }

    // Walk the path, creating folders as needed
    let parentId: string | null = null;

    for (const folderName of parts) {
      // Try to find existing folder
      const allFolders = await this.database.getFoldersBySd(sdId);
      const existingFolder = allFolders.find(
        (f: { name: string; parentId: string | null; deleted: boolean }) =>
          f.name === folderName && f.parentId === parentId && !f.deleted
      );

      if (existingFolder) {
        parentId = existingFolder.id;
      } else {
        // Create new folder
        const newFolderId = randomUUID();
        // Get order for new folder - add at end of siblings
        const siblings = allFolders.filter(
          (f: { parentId: string | null }) => f.parentId === parentId
        );
        const order = siblings.length > 0 ? Math.max(...siblings.map((f) => f.order)) + 1 : 0;

        await this.database.upsertFolder({
          id: newFolderId,
          sdId,
          name: folderName,
          parentId,
          deleted: false,
          order,
        });
        parentId = newFolderId;
        console.log(`[Import] Created folder: ${folderName} (${newFolderId})`);
      }
    }

    return parentId;
  }

  /**
   * Convert Y.XmlFragment to ProseMirror JSON
   *
   * This serializes the CRDT content to a format that can be processed
   * with ProseMirror utilities.
   */
  private yFragmentToProsemirrorJson(fragment: Y.XmlFragment): ProseMirrorNode {
    // Y.XmlFragment has a toJSON method that returns a string representation
    // But we need the actual ProseMirror JSON structure
    // We'll reconstruct it by walking the Y.Xml tree

    const convertNode = (node: Y.XmlElement | Y.XmlText): unknown => {
      if (node instanceof Y.XmlText) {
        // Text node
        const text = node.toString() as string;
        const marks: unknown[] = [];

        // Extract marks from attributes
        const attrs = node.getAttributes();
        if (attrs['bold']) marks.push({ type: 'bold' });
        if (attrs['italic']) marks.push({ type: 'italic' });
        if (attrs['strike']) marks.push({ type: 'strike' });
        if (attrs['code']) marks.push({ type: 'code' });
        if (attrs['link']) {
          const href = attrs['link'] as string;
          marks.push({ type: 'link', attrs: { href } });
        }

        return marks.length > 0 ? { type: 'text', text, marks } : { type: 'text', text };
      }

      // Element node
      const type = node.nodeName;
      const attrs = node.getAttributes();
      const content: unknown[] = [];

      // Convert children
      node.forEach((child) => {
        content.push(convertNode(child));
      });

      // Build node
      const result: Record<string, unknown> = { type };
      if (Object.keys(attrs).length > 0) {
        result['attrs'] = attrs;
      }
      if (content.length > 0) {
        result['content'] = content;
      }

      return result;
    };

    // Convert root content
    const content: unknown[] = [];
    fragment.forEach((node) => {
      content.push(convertNode(node));
    });

    return { type: 'doc', content } as ProseMirrorNode;
  }

  /**
   * Extract plain text from ProseMirror JSON for search indexing
   */
  private extractPlainText(json: { type: string; content?: unknown[] }): string {
    const texts: string[] = [];

    const extract = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      const n = node as { type?: string; text?: string; content?: unknown[] };

      if (n.type === 'text' && n.text) {
        texts.push(n.text);
      }
      if (n.content && Array.isArray(n.content)) {
        for (const child of n.content) {
          extract(child);
        }
      }
    };

    extract(json);
    return texts.join(' ');
  }

  /**
   * Create initial progress state
   */
  private createInitialProgress(): ImportProgress {
    return {
      phase: 'scanning',
      processedFiles: 0,
      totalFiles: 0,
      foldersCreated: 0,
      notesCreated: 0,
      notesSkipped: 0,
      errors: [],
    };
  }

  /**
   * Update progress and notify callback
   */
  private updateProgress(updates: Partial<ImportProgress>): void {
    Object.assign(this.progress, updates);
    if (this.progressCallback) {
      this.progressCallback({ ...this.progress });
    }
  }

  /**
   * Build result for cancelled operation
   */
  private cancelledResult(): ImportResult {
    this.updateProgress({ phase: 'cancelled' });
    return {
      success: false,
      error: 'Import cancelled',
      notesCreated: this.progress.notesCreated,
      foldersCreated: this.progress.foldersCreated,
      skipped: this.progress.notesSkipped,
      errors: this.progress.errors,
      noteIds: [],
      folderIds: [],
    };
  }

  /**
   * Build final result
   */
  private buildResult(success: boolean, noteIds: string[] = []): ImportResult {
    return {
      success,
      notesCreated: this.progress.notesCreated,
      foldersCreated: this.progress.foldersCreated,
      skipped: this.progress.notesSkipped,
      errors: this.progress.errors,
      noteIds,
      folderIds: [], // Could track this if needed
    };
  }
}

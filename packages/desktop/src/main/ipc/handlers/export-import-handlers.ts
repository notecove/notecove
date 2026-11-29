/**
 * Export/Import Handlers
 *
 * IPC handlers for export and import operations.
 */

/* eslint-disable @typescript-eslint/require-await */

import { ipcMain, dialog, BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import * as Y from 'yjs';
import * as fs from 'fs/promises';
import { getSdFileSystem } from '../../storage/sd-file-system';
import * as path from 'path';
import type { HandlerContext } from './types';
import type { SqliteDatabase } from '../../database';
import { ImportService } from '../../import/import-service';
import { scanPath } from '../../import/file-scanner';
import type { ImportProgress, ImportOptions, ScanResult } from '../../import/types';
import { convertToDocx } from '../../services/docx-export';
import { Packer } from 'docx';
import type { JSONContent } from '@tiptap/core';

// Module-level state for current import
let currentImport: ImportService | undefined;

/**
 * Register all export/import-related IPC handlers
 */
export function registerExportImportHandlers(ctx: HandlerContext): void {
  // Export operations
  ipcMain.handle('export:selectDirectory', handleSelectExportDirectory(ctx));
  ipcMain.handle('export:writeFile', handleWriteExportFile(ctx));
  ipcMain.handle('export:createDirectory', handleCreateExportDirectory(ctx));
  ipcMain.handle('export:getNotesForExport', handleGetNotesForExport(ctx));
  ipcMain.handle('export:getTasksForExport', handleGetTasksForExport(ctx));
  ipcMain.handle('export:getFolderPath', handleGetFolderPath(ctx));
  ipcMain.handle('export:showCompletionMessage', handleShowExportCompletion(ctx));
  ipcMain.handle('export:copyImageFile', handleCopyImageForExport(ctx));

  // DOCX export operations
  ipcMain.handle('export:noteToDocx', handleExportNoteToDocx(ctx));
  ipcMain.handle('export:notesToDocx', handleExportNotesToDocx(ctx));

  // Import operations
  ipcMain.handle('import:selectSource', handleSelectImportSource(ctx));
  ipcMain.handle('import:scanSource', handleScanImportSource(ctx));
  ipcMain.handle('import:execute', handleExecuteImport(ctx));
  ipcMain.handle('import:cancel', handleCancelImport(ctx));
}

/**
 * Unregister all export/import-related IPC handlers
 */
export function unregisterExportImportHandlers(): void {
  ipcMain.removeHandler('export:selectDirectory');
  ipcMain.removeHandler('export:writeFile');
  ipcMain.removeHandler('export:createDirectory');
  ipcMain.removeHandler('export:getNotesForExport');
  ipcMain.removeHandler('export:getTasksForExport');
  ipcMain.removeHandler('export:getFolderPath');
  ipcMain.removeHandler('export:showCompletionMessage');
  ipcMain.removeHandler('export:copyImageFile');
  ipcMain.removeHandler('export:noteToDocx');
  ipcMain.removeHandler('export:notesToDocx');

  ipcMain.removeHandler('import:selectSource');
  ipcMain.removeHandler('import:scanSource');
  ipcMain.removeHandler('import:execute');
  ipcMain.removeHandler('import:cancel');
}

// =============================================================================
// Export Handler Factories
// =============================================================================

function handleSelectExportDirectory(_ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<string | null> => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select Export Destination',
      buttonLabel: 'Export Here',
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    return result.filePaths[0] ?? null;
  };
}

function handleWriteExportFile(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    filePath: string,
    content: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      // eslint-disable-next-line no-restricted-syntax -- user-chosen export destination (plain)
      await fs.writeFile(filePath, content, 'utf-8');
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ctx.logger.error(
        `[Export] Failed to write file ${filePath}`,
        error instanceof Error ? error : undefined
      );
      return { success: false, error: message };
    }
  };
}

function handleCreateExportDirectory(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    dirPath: string
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      await fs.mkdir(dirPath, { recursive: true });
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ctx.logger.error(
        `[Export] Failed to create directory ${dirPath}`,
        error instanceof Error ? error : undefined
      );
      return { success: false, error: message };
    }
  };
}

function handleGetNotesForExport(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteIds: string[]
  ): Promise<
    {
      id: string;
      title: string;
      folderId: string | null;
      sdId: string;
      content: unknown;
      isEmpty: boolean;
      pinned: boolean;
      created: number;
      modified: number;
    }[]
  > => {
    const { database, crdtManager } = ctx;
    const results: {
      id: string;
      title: string;
      folderId: string | null;
      sdId: string;
      content: unknown;
      isEmpty: boolean;
      pinned: boolean;
      created: number;
      modified: number;
    }[] = [];

    // Batch fetch all notes
    const notes = await database.getNotes(noteIds);
    const noteMap = new Map(notes.map((n) => [n.id, n]));

    for (const noteId of noteIds) {
      try {
        const note = noteMap.get(noteId);
        if (!note) continue;

        // Load the note if not already loaded
        await crdtManager.loadNote(noteId, note.sdId);

        // Get the Y.Doc
        const doc = crdtManager.getDocument(noteId);
        if (!doc) continue;

        // Get the content as XML fragment and convert to JSON
        const content = doc.getXmlFragment('content');

        // Check if content is empty
        const isEmpty = content.length === 0;

        // Convert Y.XmlFragment to JSON structure that matches TipTap's JSONContent
        const jsonContent = xmlFragmentToJson(content);

        results.push({
          id: noteId,
          title: note.title || 'Untitled',
          folderId: note.folderId,
          sdId: note.sdId,
          content: jsonContent,
          isEmpty,
          pinned: note.pinned || false,
          created: note.created || Date.now(),
          modified: note.modified || Date.now(),
        });
      } catch (error) {
        ctx.logger.error(
          `[Export] Failed to get note ${noteId}`,
          error instanceof Error ? error : undefined
        );
        // Skip this note but continue with others
      }
    }

    return results;
  };
}

function handleGetTasksForExport(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    taskIds: string[]
  ): Promise<
    {
      id: string;
      title: string;
      folderId: string | null;
      sdId: string;
      content: unknown;
      isEmpty: boolean;
      pinned: boolean;
      created: number;
      modified: number;
    }[]
  > => {
    const { database, crdtManager } = ctx;
    const results: {
      id: string;
      title: string;
      folderId: string | null;
      sdId: string;
      content: unknown;
      isEmpty: boolean;
      pinned: boolean;
      created: number;
      modified: number;
    }[] = [];

    // Batch fetch all tasks
    const tasks = await (database as SqliteDatabase).getTaskRepository().getTasks(taskIds);
    const taskMap = new Map(tasks.map((t) => [t.id, t]));

    for (const taskId of taskIds) {
      try {
        const task = taskMap.get(taskId);
        if (!task) continue;

        // Load the task if not already loaded
        await crdtManager.loadNote(taskId, task.sdId, true);

        // Get the Y.Doc
        const doc = crdtManager.getDocument(taskId);
        if (!doc) continue;

        // Get the content as XML fragment and convert to JSON
        const content = doc.getXmlFragment('content');

        // Check if content is empty
        const isEmpty = content.length === 0;

        // Convert Y.XmlFragment to JSON structure that matches TipTap's JSONContent
        const jsonContent = xmlFragmentToJson(content);

        results.push({
          id: taskId,
          title: task.title || 'Untitled',
          folderId: task.folderId,
          sdId: task.sdId,
          content: jsonContent,
          isEmpty,
          pinned: task.pinned || false,
          created: task.created || Date.now(),
          modified: task.modified || Date.now(),
        });
      } catch (error) {
        ctx.logger.error(
          `[Export] Failed to get task ${taskId}`,
          error instanceof Error ? error : undefined
        );
        // Skip this task but continue with others
      }
    }

    return results;
  };
}

function handleGetFolderPath(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, folderId: string | null): Promise<string | null> => {
    const { database } = ctx;

    if (!folderId) {
      return null;
    }

    try {
      // Build full folder path by walking up the hierarchy
      const pathParts: string[] = [];
      let currentFolderId: string | null = folderId;

      while (currentFolderId) {
        const folder = await database.getFolder(currentFolderId);
        if (!folder) break;

        pathParts.unshift(folder.name);
        currentFolderId = folder.parentId;
      }

      return pathParts.length > 0 ? '/' + pathParts.join('/') : null;
    } catch (error) {
      ctx.logger.error(
        `[Export] Failed to build folder path for ${folderId}`,
        error instanceof Error ? error : undefined
      );
      return null;
    }
  };
}

function handleCopyImageForExport(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    mediaRef: string,
    destPath: string
  ): Promise<{
    success: boolean;
    error?: string;
    extension?: string;
    originalFilename?: string;
  }> => {
    const { database } = ctx;

    try {
      // Parse media reference to determine format
      // New format: notes_{noteId}_{ordinal} or tasks_{taskId}_{ordinal}
      // Legacy format: hash ID (e.g., abc123def456)
      const ordinalMatch = mediaRef.match(/^(notes|tasks)_([a-zA-Z0-9]+)_(\d+)$/);

      let sourcePath = '';
      let extension = '';
      let originalFilename: string | undefined;

      // Get SD from database
      const sd = await database.getStorageDir(sdId);
      if (!sd) {
        return { success: false, error: `Sync directory ${sdId} not found` };
      }

      if (ordinalMatch) {
        // New ordinal-based format
        const itemTypeStr = ordinalMatch[1]; // "notes" or "tasks"
        const itemId = ordinalMatch[2];
        const ordinal = ordinalMatch[3];

        if (!itemTypeStr || !itemId || !ordinal) {
          return { success: false, error: `Invalid media reference format: ${mediaRef}` };
        }

        // Build sharded path
        const shard1 = itemId.charAt(0);
        const shard2 = itemId.charAt(1);

        if (!shard1 || !shard2) {
          return { success: false, error: `Item ID too short for sharding: ${itemId}` };
        }

        // Try new co-located path first: {SD}/notes/{a}/{b}/{itemId}/attachments/
        // Then fall back to legacy media path: {SD}/media/notes/{a}/{b}/{itemId}/
        const newAttachmentsDir = path.join(
          sd.path,
          itemTypeStr,
          shard1,
          shard2,
          itemId,
          'attachments'
        );
        const legacyMediaDir = path.join(sd.path, 'media', itemTypeStr, shard1, shard2, itemId);

        // Try reading metadata from new location first, then legacy
        const newMetadataPath = path.join(newAttachmentsDir, `${ordinal}.meta.json`);
        const legacyMetadataPath = path.join(legacyMediaDir, `${ordinal}.meta.json`);

        try {
          const metadataContent = new TextDecoder().decode(
            await getSdFileSystem().readFile(newMetadataPath)
          );
          const metadata = JSON.parse(metadataContent) as {
            filename: string;
            mimeType: string;
            size: number;
            created: number;
          };
          originalFilename = metadata.filename;
        } catch {
          try {
            const metadataContent = new TextDecoder().decode(
              await getSdFileSystem().readFile(legacyMetadataPath)
            );
            const metadata = JSON.parse(metadataContent) as {
              originalFilename: string;
              mimeType: string;
              size: number;
              createdAt: number;
            };
            originalFilename = metadata.originalFilename;
          } catch {
            ctx.logger.warn(
              `[Export] Failed to read metadata for ${mediaRef}, using ordinal as filename`
            );
            originalFilename = undefined;
          }
        }

        // Find the media file (could have various extensions)
        const extensions = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'mp4', 'mov'];
        let found = false;

        // Try new co-located location first
        for (const ext of extensions) {
          const candidatePath = path.join(newAttachmentsDir, `${ordinal}.${ext}`);
          try {
            if (!(await getSdFileSystem().exists(candidatePath))) throw new Error('missing');
            sourcePath = candidatePath;
            extension = `.${ext}`;
            found = true;
            break;
          } catch {
            // Try next extension
          }
        }

        // Fall back to legacy media location if not found
        if (!found) {
          for (const ext of extensions) {
            const candidatePath = path.join(legacyMediaDir, `${ordinal}.${ext}`);
            try {
              if (!(await getSdFileSystem().exists(candidatePath))) throw new Error('missing');
              sourcePath = candidatePath;
              extension = `.${ext}`;
              found = true;
              break;
            } catch {
              // Try next extension
            }
          }
        }

        if (!found) {
          return { success: false, error: `Media file not found for ${mediaRef}` };
        }
      } else {
        // Legacy hash-based format
        // Get image metadata from database
        const image = await database.getImage(mediaRef);
        if (!image) {
          return { success: false, error: `Image ${mediaRef} not found in database` };
        }

        // Build source path (legacy flat structure)
        sourcePath = path.join(sd.path, 'media', image.filename);
        extension = path.extname(image.filename);
        originalFilename = undefined; // Legacy format doesn't preserve original filename
      }

      // Check if source exists
      try {
        if (!(await getSdFileSystem().exists(sourcePath))) throw new Error('missing');
      } catch {
        return { success: false, error: `Media file not found at ${sourcePath}` };
      }

      // Build full destination path with extension
      const fullDestPath = destPath + extension;

      // Ensure destination directory exists
      const destDir = path.dirname(fullDestPath);
      await fs.mkdir(destDir, { recursive: true });

      // Copy the file
      // eslint-disable-next-line no-restricted-syntax -- user-chosen export destination (plain)
      await fs.writeFile(fullDestPath, await getSdFileSystem().readFile(sourcePath));

      console.log(`[Export] Copied media ${mediaRef} to ${fullDestPath}`);
      return {
        success: true,
        extension,
        ...(originalFilename !== undefined && { originalFilename }),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ctx.logger.error(
        `[Export] Failed to copy media ${mediaRef}`,
        error instanceof Error ? error : undefined
      );
      return { success: false, error: message };
    }
  };
}

function handleShowExportCompletion(_ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    exportedCount: number,
    skippedCount: number,
    destinationPath: string,
    errors: string[]
  ): Promise<void> => {
    let message = `Successfully exported ${exportedCount} note${exportedCount !== 1 ? 's' : ''} to:\n${destinationPath}`;

    if (skippedCount > 0) {
      message += `\n\nSkipped ${skippedCount} empty note${skippedCount !== 1 ? 's' : ''}.`;
    }

    if (errors.length > 0) {
      message += `\n\nErrors:\n${errors.slice(0, 5).join('\n')}`;
      if (errors.length > 5) {
        message += `\n... and ${errors.length - 5} more errors`;
      }
    }

    await dialog.showMessageBox({
      type: errors.length > 0 ? 'warning' : 'info',
      title: 'Export Complete',
      message: errors.length > 0 ? 'Export completed with errors' : 'Export Complete',
      detail: message,
      buttons: ['OK'],
    });
  };
}

// =============================================================================
// Import Handler Factories
// =============================================================================

function handleSelectImportSource(_ctx: HandlerContext) {
  return async (event: IpcMainInvokeEvent, type: 'file' | 'folder'): Promise<string | null> => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const targetWindow = window ?? BrowserWindow.getFocusedWindow();
    if (!targetWindow) {
      throw new Error('No window available for dialog');
    }
    const result =
      type === 'folder'
        ? await dialog.showOpenDialog(targetWindow, {
            properties: ['openDirectory'],
            title: 'Select Folder to Import',
            buttonLabel: 'Select',
          })
        : await dialog.showOpenDialog(targetWindow, {
            properties: ['openFile'],
            filters: [{ name: 'Markdown', extensions: ['md', 'markdown'] }],
            title: 'Select Markdown File to Import',
            buttonLabel: 'Select',
          });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    return result.filePaths[0] ?? null;
  };
}

function handleScanImportSource(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sourcePath: string
  ): Promise<{ success: boolean; result?: ScanResult; error?: string }> => {
    try {
      console.log(`[Import] Scanning source: ${sourcePath}`);
      const result = await scanPath(sourcePath);
      console.log(`[Import] Scan complete: ${result.totalFiles} markdown files found`);
      return { success: true, result };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ctx.logger.error(`[Import] Scan failed: ${message}`);
      return { success: false, error: message };
    }
  };
}

function handleExecuteImport(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sourcePath: string,
    options: ImportOptions
  ): Promise<{
    success: boolean;
    notesCreated?: number;
    foldersCreated?: number;
    skipped?: number;
    noteIds?: string[];
    folderIds?: string[];
    error?: string;
  }> => {
    const { crdtManager, database, broadcastToAll } = ctx;

    try {
      // Cancel any existing import
      if (currentImport) {
        currentImport.cancel();
      }

      console.log(`[Import] Starting import from: ${sourcePath}`);
      console.log(`[Import] Options:`, JSON.stringify(options));

      // Create new import service
      currentImport = new ImportService(
        crdtManager,
        database,
        (channel: string, ...args: unknown[]) => {
          broadcastToAll(channel, ...args);
        }
      );

      // Execute import with progress callback
      const result = await currentImport.importFromPath(
        sourcePath,
        options,
        (progress: ImportProgress) => {
          broadcastToAll('import:progress', progress);
        }
      );

      currentImport = undefined;

      if (result.success) {
        console.log(
          `[Import] Import completed: ${result.notesCreated} notes, ${result.foldersCreated} folders`
        );
      } else {
        console.log(`[Import] Import failed or cancelled: ${result.error}`);
      }

      const response: {
        success: boolean;
        notesCreated?: number;
        foldersCreated?: number;
        skipped?: number;
        noteIds?: string[];
        folderIds?: string[];
        error?: string;
      } = {
        success: result.success,
        notesCreated: result.notesCreated,
        foldersCreated: result.foldersCreated,
        skipped: result.skipped,
        noteIds: result.noteIds,
        folderIds: result.folderIds,
      };
      if (result.error) {
        response.error = result.error;
      }
      return response;
    } catch (error) {
      currentImport = undefined;
      const message = error instanceof Error ? error.message : String(error);
      ctx.logger.error(`[Import] Import error: ${message}`);
      return { success: false, error: message };
    }
  };
}

function handleCancelImport(_ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<{ success: boolean }> => {
    if (currentImport) {
      console.log('[Import] Cancelling import...');
      currentImport.cancel();
      currentImport = undefined;
      return { success: true };
    }
    return { success: false };
  };
}

// =============================================================================
// DOCX Export Handler Factories
// =============================================================================

/**
 * Sanitize a string for use as a filename.
 */
function sanitizeForFilename(name: string, maxLength = 40): string {
  if (!name || name.trim() === '') return 'Untitled';
  let sanitized = name
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/_+/g, '_')
    .trim()
    .replace(/^_+|_+$/g, '');
  if (sanitized === '') return 'Untitled';
  if (sanitized.length > maxLength) {
    const truncated = sanitized.slice(0, maxLength);
    const lastSpace = truncated.lastIndexOf(' ');
    sanitized =
      lastSpace > maxLength * 0.5 ? truncated.slice(0, lastSpace).trim() : truncated.trim();
  }
  return sanitized;
}

/**
 * Export a single note to DOCX with a save dialog.
 */
function handleExportNoteToDocx(ctx: HandlerContext) {
  return async (
    event: IpcMainInvokeEvent,
    noteId: string,
    sdId: string
  ): Promise<{ success: boolean; error?: string } | null> => {
    const { database, crdtManager } = ctx;

    try {
      // Get note from database
      const note = await database.getNote(noteId);
      if (!note) {
        return { success: false, error: `Note ${noteId} not found` };
      }

      // Show save dialog
      const window = BrowserWindow.fromWebContents(event.sender);
      const targetWindow = window ?? BrowserWindow.getFocusedWindow();
      const defaultFilename = sanitizeForFilename(note.title || 'Untitled') + '.docx';

      const dialogOptions = {
        title: 'Export Note to DOCX',
        defaultPath: defaultFilename,
        filters: [
          { name: 'Word Document', extensions: ['docx'] },
          { name: 'All Files', extensions: ['*'] },
        ],
      };

      const result = targetWindow
        ? await dialog.showSaveDialog(targetWindow, dialogOptions)
        : await dialog.showSaveDialog(dialogOptions);

      if (result.canceled || !result.filePath) {
        return null;
      }

      // Load CRDT and extract content
      await crdtManager.loadNote(noteId, sdId);
      const doc = crdtManager.getDocument(noteId);
      if (!doc) {
        return { success: false, error: `Could not load CRDT for note ${noteId}` };
      }

      const content = doc.getXmlFragment('content');
      const jsonContent = xmlFragmentToJson(content);

      // Convert to DOCX
      const docxDoc = await convertToDocx(jsonContent as JSONContent, {
        title: note.title || 'Untitled',
      });

      const buffer = Buffer.from(await Packer.toBuffer(docxDoc));

      // Write file
      // eslint-disable-next-line no-restricted-syntax -- user-chosen export destination (plain)
      await fs.writeFile(result.filePath, buffer);

      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ctx.logger.error(
        `[Export] Failed to export note ${noteId} to DOCX`,
        error instanceof Error ? error : undefined
      );
      return { success: false, error: message };
    }
  };
}

/**
 * Export multiple notes to DOCX files in a directory.
 */
function handleExportNotesToDocx(ctx: HandlerContext) {
  return async (
    event: IpcMainInvokeEvent,
    noteIds: string[]
  ): Promise<{ success: boolean; exportedCount: number; errors: string[] } | null> => {
    const { database, crdtManager } = ctx;

    try {
      // Show directory picker
      const window = BrowserWindow.fromWebContents(event.sender);
      const targetWindow = window ?? BrowserWindow.getFocusedWindow();

      const dialogOptions = {
        properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[],
        title: 'Select Export Destination',
        buttonLabel: 'Export Here',
      };

      const result = targetWindow
        ? await dialog.showOpenDialog(targetWindow, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions);

      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }

      const destinationPath = result.filePaths[0]!;

      // Batch fetch notes
      const notes = await database.getNotes(noteIds);
      const noteMap = new Map(notes.map((n: { id: string }) => [n.id, n]));

      const existingFilenames = new Set<string>();
      const errors: string[] = [];
      let exportedCount = 0;

      for (const noteId of noteIds) {
        try {
          const note = noteMap.get(noteId) as
            | {
                id: string;
                title: string;
                sdId: string;
              }
            | undefined;
          if (!note) continue;

          // Load CRDT
          await crdtManager.loadNote(noteId, note.sdId);
          const doc = crdtManager.getDocument(noteId);
          if (!doc) continue;

          const content = doc.getXmlFragment('content');

          // Check if empty
          if (content.length === 0) continue;

          const jsonContent = xmlFragmentToJson(content);

          // Convert to DOCX
          const docxDoc = await convertToDocx(jsonContent as JSONContent, {
            title: note.title || 'Untitled',
          });

          const buffer = Buffer.from(await Packer.toBuffer(docxDoc));

          // Generate unique filename
          let baseFilename = sanitizeForFilename(note.title || 'Untitled');
          const lowerBase = baseFilename.toLowerCase();
          if (existingFilenames.has(lowerBase)) {
            let counter = 2;
            while (existingFilenames.has(`${baseFilename} (${counter})`.toLowerCase())) {
              counter++;
            }
            baseFilename = `${baseFilename} (${counter})`;
          }
          existingFilenames.add(baseFilename.toLowerCase());

          const filePath = path.join(destinationPath, `${baseFilename}.docx`);
          // eslint-disable-next-line no-restricted-syntax -- user-chosen export destination (plain)
          await fs.writeFile(filePath, buffer);
          exportedCount++;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          errors.push(`Error exporting note ${noteId}: ${message}`);
        }
      }

      return { success: true, exportedCount, errors };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ctx.logger.error(
        `[Export] Failed to export notes to DOCX`,
        error instanceof Error ? error : undefined
      );
      return { success: false, exportedCount: 0, errors: [message] };
    }
  };
}

// =============================================================================
// Helper Functions for XML to JSON Conversion
// =============================================================================

/**
 * Convert Y.XmlFragment to JSON (used for export)
 */
function xmlFragmentToJson(fragment: Y.XmlFragment): { type: string; content?: unknown[] } {
  const content: unknown[] = [];

  fragment.forEach((item) => {
    if (item instanceof Y.XmlElement) {
      content.push(xmlElementToJson(item));
    } else if (item instanceof Y.XmlText) {
      // Handle text with formatting
      const textContent = xmlTextToJson(item);
      if (textContent.length > 0) {
        // Text nodes need to be wrapped or returned as-is depending on context
        content.push(...textContent);
      }
    }
  });

  return { type: 'doc', content };
}

/**
 * Convert Y.XmlElement to JSON
 */
function xmlElementToJson(element: Y.XmlElement): {
  type: string;
  attrs?: Record<string, unknown>;
  content?: unknown[];
  marks?: unknown[];
} {
  const nodeName = element.nodeName;
  const result: {
    type: string;
    attrs?: Record<string, unknown>;
    content?: unknown[];
    marks?: unknown[];
  } = { type: nodeName };

  // Get attributes
  const attrs = element.getAttributes();
  if (Object.keys(attrs).length > 0) {
    result.attrs = attrs;
  }

  // Get children
  const content: unknown[] = [];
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
 * Convert Y.XmlText to JSON (handles formatting/marks)
 */
function xmlTextToJson(
  xmlText: Y.XmlText
): { type: string; text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[] }[] {
  const result: {
    type: string;
    text?: string;
    marks?: { type: string; attrs?: Record<string, unknown> }[];
  }[] = [];

  // Y.XmlText can have multiple "deltas" with different formatting
  const deltas = xmlText.toDelta() as {
    insert?: string;
    attributes?: Record<string, unknown>;
  }[];

  for (const delta of deltas) {
    if (typeof delta.insert === 'string') {
      const textNode: {
        type: string;
        text: string;
        marks?: { type: string; attrs?: Record<string, unknown> }[];
      } = {
        type: 'text',
        text: delta.insert,
      };

      // Convert attributes to marks
      if (delta.attributes && Object.keys(delta.attributes).length > 0) {
        textNode.marks = [];
        for (const [key, value] of Object.entries(delta.attributes)) {
          // Handle stackable marks like commentMark which use unique suffixes
          // e.g., "commentMark--abc123" -> "commentMark"
          const markType = key.includes('--') ? (key.split('--')[0] ?? key) : key;

          if (value === true) {
            textNode.marks.push({ type: markType });
          } else if (typeof value === 'object' && value !== null) {
            textNode.marks.push({ type: markType, attrs: value as Record<string, unknown> });
          } else if (value !== false && value !== null && value !== undefined) {
            // Handle other truthy values (like strings) as marks with the value as an attribute
            textNode.marks.push({ type: markType, attrs: { value } });
          }
        }
      }

      result.push(textNode);
    }
  }

  return result;
}

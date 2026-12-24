/**
 * Node.js FileSystemAdapter implementation
 *
 * Provides a FileSystemAdapter implementation using Node.js fs/promises
 * for use in the migration tool.
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import type { FileSystemAdapter, FileStats } from '@notecove/shared';

/**
 * FileSystemAdapter implementation for Node.js
 */
export class NodeFileSystemAdapter implements FileSystemAdapter {
  async exists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  async mkdir(dirPath: string): Promise<void> {
    await fs.mkdir(dirPath, { recursive: true });
  }

  async readFile(filePath: string): Promise<Uint8Array> {
    const buffer = await fs.readFile(filePath);
    return new Uint8Array(buffer);
  }

  async writeFile(filePath: string, data: Uint8Array): Promise<void> {
    await fs.writeFile(filePath, data);
  }

  async appendFile(filePath: string, data: Uint8Array): Promise<void> {
    await fs.appendFile(filePath, data);
  }

  async deleteFile(filePath: string): Promise<void> {
    await fs.unlink(filePath);
  }

  async listFiles(dirPath: string): Promise<string[]> {
    return await fs.readdir(dirPath);
  }

  async stat(filePath: string): Promise<FileStats> {
    const stats = await fs.stat(filePath);
    return {
      size: stats.size,
      mtimeMs: stats.mtimeMs,
      ctimeMs: stats.ctimeMs,
      isDirectory: stats.isDirectory(),
    };
  }

  joinPath(...parts: string[]): string {
    return path.join(...parts);
  }

  basename(filePath: string): string {
    return path.basename(filePath);
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
    await fs.rename(oldPath, newPath);
  }
}

/**
 * Real-disk `FileSystemAdapter` for sync-agent's physical access path.
 *
 * Deliberately a pure, untransformed passthrough to `fs.promises` — unlike admin-cli's
 * `NodeFileSystemAdapter` (`packages/admin-cli/src/node-fs-adapter.ts`), this does NOT
 * special-case `.yjson` files by stripping a leading flag byte. That quirk exists for
 * admin-cli's own CRDT-inspection tooling; stripping/transforming bytes here would
 * corrupt the byte-for-byte physical read sync-agent needs for wire transfer.
 */

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { FileStats, FileSystemAdapter } from '@notecove/shared';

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
    return fs.readFile(filePath);
  }

  async readFileRange(
    filePath: string,
    start: number,
    end: number
  ): Promise<{ data: Uint8Array; totalSize: number }> {
    const stat = await fs.stat(filePath);
    const handle = await fs.open(filePath, 'r');
    try {
      const length = Math.max(0, Math.min(end, stat.size) - start);
      const buffer = Buffer.alloc(length);
      if (length > 0) {
        await handle.read(buffer, 0, length, start);
      }
      return { data: buffer, totalSize: stat.size };
    } finally {
      await handle.close();
    }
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
    try {
      return await fs.readdir(dirPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
  }

  joinPath(...segments: string[]): string {
    return path.join(...segments);
  }

  basename(filePath: string): string {
    return path.basename(filePath);
  }

  async stat(filePath: string): Promise<FileStats> {
    const s = await fs.stat(filePath);
    return {
      size: s.size,
      mtimeMs: s.mtimeMs,
      ctimeMs: s.ctimeMs,
      isDirectory: s.isDirectory(),
    };
  }

  async rename(oldPath: string, newPath: string): Promise<void> {
    await fs.rename(oldPath, newPath);
  }
}

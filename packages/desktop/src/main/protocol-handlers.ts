/**
 * Custom Protocol Handlers
 *
 * Registers custom protocols for loading local files securely in the renderer process.
 * This avoids security restrictions on file:// protocol access.
 */

import { protocol } from 'electron';
import * as fs from 'fs';
import * as fsPromises from 'fs/promises';
import * as path from 'path';
import * as mime from 'mime-types';

/**
 * Register custom protocols for file access
 * Must be called before app is ready
 */
export function registerProtocolHandlers(): void {
  // Register nc-video:// protocol for streaming video files
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'nc-video',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true, // Important for video streaming
        bypassCSP: false,
        corsEnabled: false,
      },
    },
  ]);
}

/** Validator function that checks if a path is within a registered SD directory */
export type PathValidator = (filePath: string) => Promise<boolean> | boolean;

/**
 * Set up protocol handlers after app is ready
 * Called in app.whenReady()
 * @param isPathAllowed - validator that checks if a file path is within a registered SD directory
 */
export function setupProtocolHandlers(isPathAllowed?: PathValidator): void {
  // Handle nc-video:// protocol
  protocol.handle('nc-video', async (request) => {
    try {
      // Extract file path from nc-video://path/to/video.mp4
      const url = new URL(request.url);
      const filePath = decodeURIComponent(url.pathname);

      // Security: validate path is within a registered SD directory
      if (isPathAllowed) {
        const resolved = path.resolve(filePath);
        if (!(await Promise.resolve(isPathAllowed(resolved)))) {
          console.error(`[Protocol] Path validation failed: ${filePath}`);
          return new Response('Forbidden', { status: 403 });
        }
      }

      // Security check: ensure file exists and is readable
      try {
        await fsPromises.access(filePath, fs.constants.R_OK);
      } catch {
        console.error(`[Protocol] Video file not found: ${filePath}`);
        return new Response('File not found', { status: 404 });
      }

      // Determine MIME type from extension
      const ext = path.extname(filePath).toLowerCase();
      const mimeType = mime.lookup(ext) || 'video/mp4';

      // Get file stats for content-length header
      const stats = await fsPromises.stat(filePath);

      // Handle range requests for video seeking
      const rangeHeader = request.headers.get('range');

      if (rangeHeader) {
        // Parse range header (e.g., "bytes=0-1023")
        const parts = rangeHeader.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0]!, 10);
        const end = parts[1] ? parseInt(parts[1], 10) : stats.size - 1;
        const chunkSize = end - start + 1;

        // Create read stream for the requested range
        const stream = fs.createReadStream(filePath, { start, end });

        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
        return new Response(stream as any, {
          status: 206, // Partial Content
          headers: {
            'Content-Type': mimeType,
            'Content-Length': String(chunkSize),
            'Content-Range': `bytes ${start}-${end}/${stats.size}`,
            'Accept-Ranges': 'bytes',
          },
        });
      }

      // No range request - send entire file
      const stream = fs.createReadStream(filePath);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
      return new Response(stream as any, {
        status: 200,
        headers: {
          'Content-Type': mimeType,
          'Content-Length': String(stats.size),
          'Accept-Ranges': 'bytes',
        },
      });
    } catch (error) {
      console.error('[Protocol] Error handling nc-video request:', error);
      return new Response('Internal Server Error', { status: 500 });
    }
  });
}

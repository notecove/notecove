/**
 * Custom Protocol Handlers
 *
 * Registers custom protocols for loading local files securely in the renderer process.
 * This avoids security restrictions on file:// protocol access.
 */

import { protocol } from 'electron';
import * as path from 'path';
import * as mime from 'mime-types';
import { serveFileRange } from './storage/ranged-file-response';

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

      // Determine MIME type from extension
      const ext = path.extname(filePath).toLowerCase();
      const mimeType = mime.lookup(ext) || 'video/mp4';

      // Streams through the SD file system, so encrypted SDs serve plaintext ranges
      return await serveFileRange(filePath, request.headers.get('range'), mimeType);
    } catch (error) {
      console.error('[Protocol] Error handling nc-video request:', error);
      return new Response('Internal Server Error', { status: 500 });
    }
  });
}

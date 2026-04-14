/**
 * OCR Sidecar Utilities
 *
 * Manages the `.ocr.txt` sidecar files stored alongside PDF attachments in the
 * SD directory structure. Each sidecar lives at:
 *   {itemPaths.root}/attachments/{attachmentId}.ocr.txt
 *
 * Sidecar files are derived/cached data (not CRDT-backed), so they don't need
 * to participate in the sync protocol. They are regenerated on-demand.
 */

import * as fs from 'fs/promises';
import * as path from 'path';

/**
 * Derive the path to the OCR sidecar file for a given attachment.
 */
export function getOcrSidecarPath(attachmentsDir: string, attachmentId: string): string {
  return path.join(attachmentsDir, `${attachmentId}.ocr.txt`);
}

/**
 * Read the OCR sidecar for a given attachment.
 * Returns null if the sidecar does not exist yet.
 */
export async function readOcrSidecar(
  attachmentsDir: string,
  attachmentId: string
): Promise<string | null> {
  const sidecarPath = getOcrSidecarPath(attachmentsDir, attachmentId);
  try {
    return await fs.readFile(sidecarPath, 'utf-8');
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

/**
 * Write (or overwrite) the OCR sidecar for a given attachment.
 */
export async function writeOcrSidecar(
  attachmentsDir: string,
  attachmentId: string,
  text: string
): Promise<void> {
  const sidecarPath = getOcrSidecarPath(attachmentsDir, attachmentId);
  await fs.writeFile(sidecarPath, text, 'utf-8');
}

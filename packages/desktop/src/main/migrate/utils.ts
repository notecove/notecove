/**
 * Migration Utility Functions
 */

import { generateBase32Id as generateBase32IdShared } from '@notecove/shared';

/**
 * Base32 alphabet used for IDs (Crockford variant, lowercase)
 */
const BASE32_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

/**
 * Check if a string is a valid Base32 ID (26 characters, Crockford alphabet)
 */
export function isBase32Id(id: string): boolean {
  if (id.length !== 26) return false;

  for (const char of id) {
    if (!BASE32_ALPHABET.includes(char)) {
      return false;
    }
  }

  return true;
}

/**
 * Check if a string is a valid Base64 ID (legacy format)
 * Base64 IDs are typically 22 characters for UUIDs encoded in URL-safe base64
 */
export function isBase64Id(id: string): boolean {
  // Base64 URL-safe alphabet
  const base64UrlAlphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  // Legacy IDs could be various lengths, but typically 22 chars for UUID-based
  if (id.length < 20 || id.length > 30) return false;

  for (const char of id) {
    if (!base64UrlAlphabet.includes(char)) {
      return false;
    }
  }

  return true;
}

/**
 * Generate a new Base32 ID
 */
export function generateBase32Id(): string {
  return generateBase32IdShared();
}

/**
 * Extract first two characters for sharding
 */
export function getShardPath(id: string): { first: string; second: string } {
  return {
    first: id.charAt(0),
    second: id.charAt(1),
  };
}

/**
 * Format a number with thousand separators
 */
export function formatNumber(n: number): string {
  return n.toLocaleString();
}

/**
 * Format duration in milliseconds as human-readable string
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 3600000) return `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`;
  return `${Math.floor(ms / 3600000)}h ${Math.floor((ms % 3600000) / 60000)}m`;
}

/**
 * Create a progress bar string
 */
export function createProgressBar(current: number, total: number, width = 40): string {
  const percentage = total > 0 ? current / total : 0;
  const filled = Math.round(percentage * width);
  const empty = width - filled;

  const bar = '█'.repeat(filled) + '░'.repeat(empty);
  const pct = (percentage * 100).toFixed(1);

  return `[${bar}] ${pct}% (${formatNumber(current)}/${formatNumber(total)})`;
}

/**
 * Safely read JSON file
 */
export async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    const { readFile } = await import('fs/promises');
    const content = await readFile(filePath, 'utf-8');
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
}

/**
 * Safely write JSON file
 */
export async function writeJsonFile(filePath: string, data: unknown): Promise<boolean> {
  try {
    const { writeFile } = await import('fs/promises');
    await writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch {
    return false;
  }
}

/**
 * Verify a file exists and is readable
 */
export async function verifyFile(filePath: string): Promise<boolean> {
  try {
    const { access, constants } = await import('fs/promises');
    await access(filePath, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Copy a file with verification
 */
export async function copyFileWithVerify(
  source: string,
  dest: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { copyFile, stat } = await import('fs/promises');

    // Copy the file
    await copyFile(source, dest);

    // Verify sizes match
    const [sourceStats, destStats] = await Promise.all([stat(source), stat(dest)]);

    if (sourceStats.size !== destStats.size) {
      return {
        success: false,
        error: `Size mismatch after copy: source=${sourceStats.size}, dest=${destStats.size}`,
      };
    }

    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Move a file with verification (copy-verify-delete pattern)
 */
export async function moveFileWithVerify(
  source: string,
  dest: string
): Promise<{ success: boolean; error?: string }> {
  // First copy with verification
  const copyResult = await copyFileWithVerify(source, dest);

  if (!copyResult.success) {
    return copyResult;
  }

  // Then delete source
  try {
    const { unlink } = await import('fs/promises');
    await unlink(source);
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: `Copy succeeded but failed to delete source: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/**
 * Rename a directory with atomic pattern
 * Uses a temporary name to avoid collisions
 */
export async function renameDirectoryAtomic(
  source: string,
  dest: string
): Promise<{ success: boolean; error?: string }> {
  const { rename, mkdir } = await import('fs/promises');
  const path = await import('path');

  // Ensure parent directory exists
  const destParent = path.dirname(dest);
  try {
    await mkdir(destParent, { recursive: true });
  } catch {
    // Parent might already exist
  }

  // Use a temporary name first (to avoid collision if source and dest overlap)
  const tempName = `${source}.migrating`;

  try {
    // Step 1: Rename to temporary
    await rename(source, tempName);

    // Step 2: Rename to final destination
    await rename(tempName, dest);

    return { success: true };
  } catch (error) {
    // Try to restore if partial failure
    try {
      const { existsSync } = await import('fs');
      if (existsSync(tempName) && !existsSync(source)) {
        await rename(tempName, source);
      }
    } catch {
      // Restoration failed
    }

    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

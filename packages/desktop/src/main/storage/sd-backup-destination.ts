import { stat } from 'fs/promises';

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Picks the folder to pre-fill as the default location in the native folder picker when
 * offering to back up an old SD: the user's Downloads folder if it exists, else Documents.
 */
export async function resolveDefaultBackupParent(
  downloadsPath: string,
  documentsPath: string
): Promise<string> {
  if (await pathExists(downloadsPath)) return downloadsPath;
  return documentsPath;
}

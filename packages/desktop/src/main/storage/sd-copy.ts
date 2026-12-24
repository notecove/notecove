import { readdir, mkdir } from 'fs/promises';
import { dirname, join } from 'path';
import { getSdFileSystem } from './sd-file-system';

/**
 * Recursively copy a directory between (or within) storage directories.
 *
 * Directory names are never encrypted, so directories are walked with plain `fs`; file
 * contents go through getSdFileSystem(), so they are decrypted with the source SD's key and
 * re-encrypted with the destination SD's key (raw fs.cp would copy ciphertext verbatim).
 */
export async function copySdDir(src: string, dest: string): Promise<void> {
  const sdFs = getSdFileSystem();
  await mkdir(dest, { recursive: true });
  for (const entry of await readdir(src, { withFileTypes: true })) {
    const from = join(src, entry.name);
    const to = join(dest, entry.name);
    if (entry.isDirectory()) {
      await copySdDir(from, to);
    } else if (entry.isFile()) {
      await sdFs.writeFile(to, await sdFs.readFile(from));
    }
  }
}

/** Write a UTF-8 text file into an SD (creating parent dirs), encrypting if the SD is. */
export async function writeSdTextFile(filePath: string, content: string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  await getSdFileSystem().writeFile(filePath, new TextEncoder().encode(content));
}

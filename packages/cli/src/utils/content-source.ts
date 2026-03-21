import fs from 'fs/promises';
import { Readable } from 'stream';

/**
 * Reads content from a file path, or from stdin when path is '-'.
 *
 * Using '-' as the path is the standard Unix convention for stdin.
 * Example: `echo "hello" | notecove note create --content-file -`
 */
export async function readContentFromPath(
  filePath: string,
  stdin: Readable = process.stdin as Readable
): Promise<string> {
  if (filePath === '-') {
    const chunks: Buffer[] = [];
    for await (const chunk of stdin) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
    }
    return Buffer.concat(chunks).toString('utf-8');
  }
  return fs.readFile(filePath, 'utf-8');
}

/**
 * HTTP range responses for SD files (nc-video://), served through the SD file system so
 * encrypted storage directories stream plaintext, decrypting only the frames a range needs.
 */

import { SdLockedError } from '@shared/crypto/sd-key-registry';
import { getSdFileSystem } from './sd-file-system';

/** Bytes pulled from the adapter per stream chunk */
const CHUNK_BYTES = 1024 * 1024;

type RangeSpec = { start: number; end: number } | 'unsatisfiable' | 'ignore';

/** Parse a single-range `bytes=` header against a known size. Multi-range requests are ignored. */
function parseRange(header: string, size: number): RangeSpec {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return 'ignore';
  let start: number;
  let end: number;
  if (m[1] === '') {
    const suffix = parseInt(m[2]!, 10);
    if (suffix === 0) return 'unsatisfiable';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = parseInt(m[1]!, 10);
    end = m[2] === '' ? size - 1 : Math.min(parseInt(m[2]!, 10), size - 1);
  }
  if (start >= size || end < start) return 'unsatisfiable';
  return { start, end };
}

function streamRange(filePath: string, start: number, endInclusive: number): ReadableStream {
  const fsa = getSdFileSystem();
  let pos = start;
  return new ReadableStream({
    async pull(controller) {
      if (pos > endInclusive) {
        controller.close();
        return;
      }
      try {
        const upto = Math.min(pos + CHUNK_BYTES, endInclusive + 1);
        const { data } = await fsa.readFileRange!(filePath, pos, upto);
        if (data.length === 0) {
          controller.close();
          return;
        }
        pos += data.length;
        controller.enqueue(data);
      } catch (e) {
        controller.error(e);
      }
    },
  });
}

/**
 * Serve `filePath` (200 for the whole file, 206 for a satisfiable Range, 416 otherwise).
 * 404 if the file is missing, 423 if its storage directory is locked.
 */
export async function serveFileRange(
  filePath: string,
  rangeHeader: string | null,
  mimeType: string
): Promise<Response> {
  const fsa = getSdFileSystem();
  let size: number;
  try {
    // A zero-length range read yields the (plaintext) size without moving any data.
    size = (await fsa.readFileRange!(filePath, 0, 0)).totalSize;
  } catch (e) {
    if (e instanceof SdLockedError)
      return new Response('Storage directory is locked', { status: 423 });
    if ((e as { code?: unknown }).code === 'ENOENT') {
      return new Response('File not found', { status: 404 });
    }
    throw e;
  }

  const base = { 'Content-Type': mimeType, 'Accept-Ranges': 'bytes' };
  const range = rangeHeader ? parseRange(rangeHeader, size) : 'ignore';

  if (range === 'unsatisfiable') {
    return new Response('Range Not Satisfiable', {
      status: 416,
      headers: { ...base, 'Content-Range': `bytes */${size}` },
    });
  }
  if (range === 'ignore') {
    if (size === 0) return new Response(new Uint8Array(0), { status: 200, headers: base });
    return new Response(streamRange(filePath, 0, size - 1), {
      status: 200,
      headers: { ...base, 'Content-Length': String(size) },
    });
  }
  return new Response(streamRange(filePath, range.start, range.end), {
    status: 206,
    headers: {
      ...base,
      'Content-Length': String(range.end - range.start + 1),
      'Content-Range': `bytes ${range.start}-${range.end}/${size}`,
    },
  });
}

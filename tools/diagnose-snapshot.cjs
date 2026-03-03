#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const fzstd = require(path.join(__dirname, '..', 'node_modules', '.pnpm', 'fzstd@0.1.1', 'node_modules', 'fzstd'));

const snapshotPath = process.argv[2];
if (!snapshotPath) { console.error('Usage: node tools/diagnose-snapshot.cjs <snapshot-path>'); process.exit(1); }

function decodeVarint(buffer, offset) {
  let value = 0, shift = 0, bytesRead = 0;
  while (offset < buffer.length) {
    const byte = buffer[offset]; value |= (byte & 0x7f) << shift; offset++; bytesRead++;
    if ((byte & 0x80) === 0) break; shift += 7;
  }
  return { value, bytesRead };
}

async function main() {
  const Y = await import('yjs');
  let data = new Uint8Array(fs.readFileSync(snapshotPath));

  // Check if zstd compressed
  if (data.length >= 4 && data[0] === 0x28 && data[1] === 0xB5 && data[2] === 0x2F && data[3] === 0xFD) {
    console.log('Decompressing zstd...');
    data = fzstd.decompress(data);
  }

  console.log('Size:', data.length);
  const magic = String.fromCharCode(data[0], data[1], data[2], data[3]);
  console.log('Magic:', magic, magic === 'NCSS' ? '(valid)' : '(INVALID)');
  console.log('Version:', data[4]);
  console.log('Status:', data[5] === 1 ? 'complete' : 'incomplete');

  // Parse vector clock
  let offset = 6;
  const vcCount = data[offset]; offset++;
  console.log('Vector clock entries:', vcCount);
  for (let i = 0; i < vcCount; i++) {
    const idLen = data[offset]; offset++;
    const instId = Buffer.from(data.slice(offset, offset + idLen)).toString(); offset += idLen;
    const seqR = decodeVarint(data, offset); offset += seqR.bytesRead;
    const offR = decodeVarint(data, offset); offset += offR.bytesRead;
    const fnLen = data[offset]; offset++;
    const fn = Buffer.from(data.slice(offset, offset + fnLen)).toString(); offset += fnLen;
    console.log(`  ${instId}: seq=${seqR.value} offset=${offR.value} file=${fn}`);
  }

  // Apply doc state
  const docState = data.slice(offset);
  console.log('Doc state size:', docState.length);
  const doc = new Y.Doc();
  Y.applyUpdate(doc, docState);
  const metadata = doc.getMap('metadata');
  for (const key of Array.from(metadata.keys()).sort()) {
    console.log(`  ${key}: ${JSON.stringify(metadata.get(key))}`);
  }
  doc.destroy();
}
main().catch(e => { console.error(e); process.exit(1); });

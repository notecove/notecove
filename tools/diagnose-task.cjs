#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const sdPath = process.argv[2];
const taskId = process.argv[3];
if (!sdPath || !taskId) { console.error('Usage: node tools/diagnose-task.cjs <sd-path> <task-id>'); process.exit(1); }
const LOG_MAGIC = 0x4E434C47;
const LOG_HEADER_SIZE = 5;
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
  const s1 = taskId[0], s2 = taskId[1];
  const taskDir = path.join(sdPath, 'tasks', s1, s2, taskId);
  const logsDir = path.join(taskDir, 'logs');
  const logFiles = fs.readdirSync(logsDir).filter(f => f.endsWith('.crdtlog')).sort();
  const doc = new Y.Doc();
  for (const logFile of logFiles) {
    const buffer = new Uint8Array(fs.readFileSync(path.join(logsDir, logFile)));
    if (buffer.length < LOG_HEADER_SIZE) continue;
    const magic = (buffer[0] << 24) | (buffer[1] << 16) | (buffer[2] << 8) | buffer[3];
    if (magic !== LOG_MAGIC) continue;
    let offset = LOG_HEADER_SIZE, count = 0;
    while (offset < buffer.length) {
      const lenResult = decodeVarint(buffer, offset);
      if (lenResult.value === 0) break;
      offset += lenResult.bytesRead;
      if (offset + lenResult.value > buffer.length) break;
      let pos = offset; pos += 8;
      const seqResult = decodeVarint(buffer, pos); pos += seqResult.bytesRead;
      const dataLen = lenResult.value - 8 - seqResult.bytesRead;
      Y.applyUpdate(doc, buffer.slice(pos, pos + dataLen));
      offset += lenResult.value; count++;
    }
    console.log(`${logFile}: ${count} entries`);
  }
  const metadata = doc.getMap('metadata');
  for (const key of Array.from(metadata.keys()).sort()) {
    console.log(`  ${key}: ${JSON.stringify(metadata.get(key))}`);
  }
  doc.destroy();
}
main().catch(e => { console.error(e); process.exit(1); });

/**
 * Decode the actual update bytes from the test to understand
 * why they don't add renderer's client ID to main's state vector
 */

const Y = require('yjs');

console.log('\n=== Decoding actual update from test ===\n');

// From the test log line 89:
// [DocumentSnapshot] Update bytes (first 50): 01 01 c9 e8 8d fa 09 1f 84 ee a6 e2 d7 03 bb 07 01 54 00

// Let me get the full update by reconstructing it
// Actually, let me just capture a delete update in a controlled environment

// Simulate the scenario:
const mainDoc = new Y.Doc({ guid: 'default-note' });
const mainContent = mainDoc.getXmlFragment('content');

const mainUndoManager = new Y.UndoManager(mainContent, {
  trackedOrigins: new Set(),
  captureTimeout: 500,
});

console.log('Main creates content:');
console.log('  Main clientID:', mainDoc.clientID);

const p = new Y.XmlElement('paragraph');
const t = new Y.XmlText();
t.insert(0, 'Welcome to NoteCove');
p.insert(0, [t]);
mainContent.insert(0, [p]);

const initialState = Y.encodeStateAsUpdate(mainDoc);
console.log('  Initial state size:', initialState.length);
console.log('');

// Renderer loads it
const rendererDoc = new Y.Doc({ guid: 'default-note' });
const rendererContent = rendererDoc.getXmlFragment('content');

const rendererUndoManager = new Y.UndoManager(rendererContent, {
  trackedOrigins: new Set(),
  captureTimeout: 500,
});

console.log('Renderer loads state:');
console.log('  Renderer clientID:', rendererDoc.clientID);

Y.applyUpdate(rendererDoc, initialState, 'load');
console.log('  Content after load:', rendererContent.toJSON());
console.log('');

// Renderer deletes the content
console.log('Renderer deletes all content:');
let deleteUpdate = null;
rendererDoc.on('update', (update, origin) => {
  if (!deleteUpdate) {
    deleteUpdate = update;
    console.log(`  Delete update size: ${update.length} bytes`);
    console.log(
      `  Update bytes: ${Array.from(update)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join(' ')}`
    );
  }
});

const para = rendererContent.get(0);
const textNode = para.get(0);
textNode.delete(0, textNode.length);

console.log('  Content after delete:', rendererContent.toJSON());

// Decode the delete update
const decoded = Y.decodeUpdate(deleteUpdate);
console.log('');
console.log('Decoded delete update:');
console.log('  Number of structs:', decoded.structs.length);

for (let i = 0; i < decoded.structs.length; i++) {
  const struct = decoded.structs[i];
  console.log(`  Struct ${i + 1}:`);
  console.log(`    Client ID: ${struct.id?.client}`);
  console.log(`    Clock: ${struct.id?.clock}`);
  console.log(`    Length: ${struct.length}`);
  console.log(`    Info: ${struct.info} (${struct.info === 1 ? 'deleted' : 'other'})`);

  if (struct.content) {
    console.log(`    Content type: ${struct.content.constructor?.name || 'unknown'}`);
    if (struct.content.str !== undefined) {
      console.log(`    Content string: "${struct.content.str}"`);
    }
  }
}

console.log('');
console.log('Renderer state vector after delete:');
const rendererSV = Y.encodeStateVector(rendererDoc);
console.log(
  '  ' + rendererSV.length + ' bytes:',
  Array.from(rendererSV)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);
console.log('  Number of clients:', rendererSV[0]);
console.log('');

// Now apply to main
console.log('Applying delete to main:');
const mainSVBefore = Y.encodeStateVector(mainDoc);
console.log('  Main state vector BEFORE:');
console.log(
  '    ' + mainSVBefore.length + ' bytes:',
  Array.from(mainSVBefore)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);
console.log('    Number of clients:', mainSVBefore[0]);

Y.applyUpdate(mainDoc, deleteUpdate, 'ipc');

const mainSVAfter = Y.encodeStateVector(mainDoc);
console.log('  Main state vector AFTER:');
console.log(
  '    ' + mainSVAfter.length + ' bytes:',
  Array.from(mainSVAfter)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);
console.log('    Number of clients:', mainSVAfter[0]);

console.log('');
console.log('Main content after delete:', mainContent.toJSON());

console.log('');
console.log('CRITICAL QUESTION:');
console.log('  Does the delete update contain operations from renderer client ID?');
console.log('  Renderer client ID:', rendererDoc.clientID);
console.log(
  '  Structs in update:',
  decoded.structs.map((s) => `client=${s.id?.client}`).join(', ')
);

const containsRendererClient = decoded.structs.some((s) => s.id?.client === rendererDoc.clientID);
console.log('  Answer:', containsRendererClient ? 'YES' : 'NO');

if (!containsRendererClient) {
  console.log('');
  console.log('  *** THIS IS THE PROBLEM! ***');
  console.log('  The delete update does NOT contain operations from renderer client ID!');
  console.log('  Therefore, main does NOT add renderer to its state vector!');
  console.log('  This explains why subsequent typing updates (which DO use renderer client ID)');
  console.log("  are ignored by main - main doesn't know about renderer client!");
}

mainUndoManager.destroy();
rendererUndoManager.destroy();

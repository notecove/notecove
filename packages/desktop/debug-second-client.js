/**
 * Identify what creates the second client in TipTap's Y.Doc
 *
 * This script simulates the exact scenario:
 * 1. Create Y.Doc with same GUID in both renderer and main
 * 2. Main creates initial welcome content
 * 3. Renderer loads that state
 * 4. TipTap extension creates its Y.js structures
 * 5. Compare state vectors to see what added the second client
 */

const Y = require('yjs');

console.log('\n=== Investigating Second Client Creation ===\n');

// Simulate main process creating initial content
const mainDoc = new Y.Doc({ guid: 'default-note' });
const mainContent = mainDoc.getXmlFragment('content');

console.log('Step 1: Main creates welcome content');
console.log('  Main doc.clientID:', mainDoc.clientID);

const p1 = new Y.XmlElement('paragraph');
const t1 = new Y.XmlText();
t1.insert(0, 'Welcome to NoteCove');
p1.insert(0, [t1]);
mainContent.insert(0, [p1]);

const initialState = Y.encodeStateAsUpdate(mainDoc);
const mainStateVector = Y.encodeStateVector(mainDoc);
console.log(
  '  Main state vector:',
  mainStateVector.length,
  'bytes, hex:',
  Array.from(mainStateVector)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);
console.log('  Initial state size:', initialState.length, 'bytes');
console.log('');

// Simulate renderer loading the state
const rendererDoc = new Y.Doc({ guid: 'default-note' });
const rendererContent = rendererDoc.getXmlFragment('content');

console.log('Step 2: Renderer loads state from main');
console.log('  Renderer doc.clientID:', rendererDoc.clientID);

const stateVectorBefore = Y.encodeStateVector(rendererDoc);
console.log(
  '  Renderer state vector BEFORE loading:',
  stateVectorBefore.length,
  'bytes, hex:',
  Array.from(stateVectorBefore)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);

Y.applyUpdate(rendererDoc, initialState, 'load');

const stateVectorAfter = Y.encodeStateVector(rendererDoc);
console.log(
  '  Renderer state vector AFTER loading:',
  stateVectorAfter.length,
  'bytes, hex:',
  Array.from(stateVectorAfter)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);
console.log('  Renderer content:', rendererContent.toJSON());
console.log('');

// Now simulate what TipTap does
console.log('Step 3: Simulating TipTap initialization');

// TipTap creates an UndoManager
const undoManager = new Y.UndoManager(rendererContent, {
  trackedOrigins: new Set(),
  captureTimeout: 500,
});

const stateVectorAfterUndo = Y.encodeStateVector(rendererDoc);
console.log(
  '  After UndoManager creation:',
  stateVectorAfterUndo.length,
  'bytes, hex:',
  Array.from(stateVectorAfterUndo)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);

// Check if there are any other structures TipTap might create
// Let's examine the doc internals
console.log('  Doc internals after UndoManager:');
console.log('    doc.share.size:', rendererDoc.share.size);
console.log('    doc.share keys:', Array.from(rendererDoc.share.keys()));

// Check if any other shared types exist
for (const [key, value] of rendererDoc.share.entries()) {
  console.log(`    share["${key}"]:`);
  console.log('      type:', value.constructor.name);
  if (value instanceof Y.XmlFragment) {
    console.log('      length:', value.length);
  }
}

console.log('');

// Now let's see if making ANY change creates the second client
console.log('Step 4: Make a small change to see what happens');
const capturedUpdates = [];
rendererDoc.on('update', (update) => {
  capturedUpdates.push(update);
});

// Make the smallest possible change
const para = rendererContent.get(0);
const textNode = para.get(0);
textNode.insert(textNode.length, '!');

console.log('  After inserting "!":');
console.log('  Number of updates captured:', capturedUpdates.length);
for (let i = 0; i < capturedUpdates.length; i++) {
  console.log(`    Update ${i + 1}: ${capturedUpdates[i].length} bytes`);

  // Decode the update
  const decoded = Y.decodeUpdate(capturedUpdates[i]);
  console.log(
    `    Decoded update ${i + 1}:`,
    JSON.stringify(
      decoded,
      (key, value) => {
        if (typeof value === 'bigint') return value.toString();
        if (value instanceof Uint8Array) return `Uint8Array(${value.length})`;
        return value;
      },
      2
    )
  );
}

const stateVectorAfterChange = Y.encodeStateVector(rendererDoc);
console.log(
  '  Renderer state vector after change:',
  stateVectorAfterChange.length,
  'bytes, hex:',
  Array.from(stateVectorAfterChange)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);

// Count clients in state vector
const countClients = (stateVector) => {
  if (stateVector.length === 0) return 0;
  // First byte is the number of clients
  return stateVector[0];
};

console.log('');
console.log('Client count summary:');
console.log('  Main (initial):', countClients(mainStateVector));
console.log('  Renderer before load:', countClients(stateVectorBefore));
console.log('  Renderer after load:', countClients(stateVectorAfter));
console.log('  Renderer after UndoManager:', countClients(stateVectorAfterUndo));
console.log('  Renderer after change:', countClients(stateVectorAfterChange));

undoManager.destroy();

/**
 * Solve the mystery: Why doesn't the 769-byte update add renderer's client to main's state vector?
 */

const Y = require('yjs');

console.log('\n=== The 769-byte Update Mystery ===\n');

// Simulate main creating welcome content
const mainDoc = new Y.Doc({ guid: 'default-note' });
const mainContent = mainDoc.getXmlFragment('content');

// CRITICAL: Add UndoManager to match our DocumentSnapshot
const mainUndoManager = new Y.UndoManager(mainContent, {
  trackedOrigins: new Set(),
  captureTimeout: 500,
});

console.log('Main creates complex welcome content:');
console.log('  Main clientID:', mainDoc.clientID);

// Create a more complex welcome structure like the real app
const heading = new Y.XmlElement('heading');
const h1 = new Y.XmlText();
h1.insert(0, 'Welcome to NoteCove');
heading.insert(0, [h1]);

const p1 = new Y.XmlElement('paragraph');
const t1 = new Y.XmlText();
t1.insert(0, 'Your notes, beautifully organized and always in sync');
p1.insert(0, [t1]);

// Add several more paragraphs to get closer to the real welcome content size
for (let i = 0; i < 10; i++) {
  const p = new Y.XmlElement('paragraph');
  const t = new Y.XmlText();
  t.insert(0, `Paragraph ${i + 1} with some text`);
  p.insert(0, [t]);
  mainContent.insert(mainContent.length, [p]);
}

mainContent.insert(0, [heading, p1]);

const mainStateVector1 = Y.encodeStateVector(mainDoc);
console.log(
  '  Main state vector:',
  mainStateVector1.length,
  'bytes, clients:',
  mainStateVector1[0] || 0
);
console.log('');

// Get the initial state
const initialState = Y.encodeStateAsUpdate(mainDoc);
console.log('  Initial state size:', initialState.length, 'bytes');
console.log('');

// Renderer loads it
const rendererDoc = new Y.Doc({ guid: 'default-note' });
const rendererContent = rendererDoc.getXmlFragment('content');

// CRITICAL: Add UndoManager to match TipTap
const rendererUndoManager = new Y.UndoManager(rendererContent, {
  trackedOrigins: new Set(),
  captureTimeout: 500,
});

console.log('Renderer loads state:');
console.log('  Renderer clientID:', rendererDoc.clientID);

// Check state vector before loading
const rendererSVBefore = Y.encodeStateVector(rendererDoc);
console.log(
  '  Renderer state vector BEFORE load:',
  rendererSVBefore.length,
  'bytes, clients:',
  rendererSVBefore[0] || 0
);

Y.applyUpdate(rendererDoc, initialState, 'load');

const rendererSVAfter = Y.encodeStateVector(rendererDoc);
console.log(
  '  Renderer state vector AFTER load:',
  rendererSVAfter.length,
  'bytes, clients:',
  rendererSVAfter[0] || 0
);
console.log('');

// Now capture what happens next - simulating TipTap initialization
console.log('Capturing updates after load (simulating TipTap initialization):');
const capturedUpdates = [];
rendererDoc.on('update', (update, origin) => {
  console.log(`  [Update event] size: ${update.length} bytes, origin: ${origin || 'none'}`);
  capturedUpdates.push({ update, origin, sv: Y.encodeStateVector(rendererDoc) });
});

// Check current state vector
const currentSV = Y.encodeStateVector(rendererDoc);
console.log(
  '  Current renderer state vector:',
  currentSV.length,
  'bytes, clients:',
  currentSV[0] || 0
);
console.log('  Current renderer content items:', rendererContent.length);

// In the real app, the 769-byte update appears right after loading
// But in this simulation, there are no automatic updates
// This suggests the 769-byte update is NOT from Y.js/UndoManager initialization
// but from something TipTap does when syncing its ProseMirror state

console.log('');
console.log('HYPOTHESIS:');
console.log('  The 769-byte update might be TipTap re-encoding the entire document');
console.log('  when it syncs ProseMirror state with Y.js.');
console.log('  If TipTap creates NEW Y.js items (even for existing content),');
console.log("  those new items would have renderer's client ID.");
console.log('');

// Try to simulate what TipTap might do:
// TipTap's ySyncPlugin creates a ProseMirror document from the Y.XmlFragment
// and then syncs any differences back to Y.js
// If there are any differences in representation, it would create new items

console.log('Simulating possible TipTap behavior:');
console.log('  If TipTap modifies the document structure during sync...');

// Let's say TipTap adds an attribute or modifies an element
const firstItem = rendererContent.get(0);
if (firstItem instanceof Y.XmlElement) {
  firstItem.setAttribute('id', 'heading-1');
  console.log('  Added attribute to heading element');
}

console.log('');
console.log('Captured updates:', capturedUpdates.length);
for (let i = 0; i < capturedUpdates.length; i++) {
  const { update, origin, sv } = capturedUpdates[i];
  console.log(
    `  Update ${i + 1}: ${update.length} bytes, origin: ${origin}, state vector after: ${sv.length} bytes (${sv[0] || 0} clients)`
  );

  // Decode to see what's in it
  const decoded = Y.decodeUpdate(update);
  console.log(`    Structs: ${decoded.structs.length}`);
  if (decoded.structs.length > 0) {
    const struct = decoded.structs[0];
    console.log(
      `    First struct client ID: ${struct.id?.client} (renderer is ${rendererDoc.clientID})`
    );
  }
}

console.log('');
console.log(
  'Final renderer state vector:',
  Y.encodeStateVector(rendererDoc).length,
  'bytes, clients:',
  Y.encodeStateVector(rendererDoc)[0] || 0
);

// Now apply those updates to main
console.log('');
console.log('Applying updates to main:');
for (let i = 0; i < capturedUpdates.length; i++) {
  const beforeSV = Y.encodeStateVector(mainDoc);
  Y.applyUpdate(mainDoc, capturedUpdates[i].update, 'ipc');
  const afterSV = Y.encodeStateVector(mainDoc);

  console.log(`  After update ${i + 1}:`);
  console.log(`    Before: ${beforeSV.length} bytes, ${beforeSV[0] || 0} clients`);
  console.log(`    After: ${afterSV.length} bytes, ${afterSV[0] || 0} clients`);
}

const finalMainSV = Y.encodeStateVector(mainDoc);
console.log('');
console.log('Final main state vector:', finalMainSV.length, 'bytes, clients:', finalMainSV[0] || 0);

console.log('');
console.log('KEY QUESTION:');
console.log('  What is TipTap doing during initialization that generates');
console.log("  a 769-byte update with renderer's client ID operations,");
console.log("  but when applied to main, doesn't add renderer to state vector?");

mainUndoManager.destroy();
rendererUndoManager.destroy();

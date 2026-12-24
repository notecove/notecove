/**
 * Capture and decode the 769-byte update from TipTap initialization
 */

const Y = require('yjs');

console.log('\n=== Simulating the exact 769-byte TipTap update scenario ===\n');

// Step 1: Main creates welcome content
const mainDoc = new Y.Doc({ guid: 'default-note' });
const mainContent = mainDoc.getXmlFragment('content');

console.log('Main creates welcome content:');
const p1 = new Y.XmlElement('heading');
const t1 = new Y.XmlText();
t1.insert(0, 'Welcome to NoteCove');
p1.insert(0, [t1]);

const p2 = new Y.XmlElement('paragraph');
const t2 = new Y.XmlText();
t2.insert(0, 'Your notes, ');
const bold = new Y.XmlElement('bold');
const boldText = new Y.XmlText();
boldText.insert(0, 'beautifully organized');
bold.insert(0, [boldText]);
t2.insertEmbed(12, bold);
t2.insert(12 + bold.length, ' and ');
const italic = new Y.XmlElement('italic');
const italicText = new Y.XmlText();
italicText.insert(0, 'always in sync');
italic.insert(0, [italicText]);
t2.insertEmbed(17 + bold.length, italic);
p2.insert(0, [t2]);

mainContent.insert(0, [p1, p2]);

console.log('  Main clientID:', mainDoc.clientID);
const mainStateVector1 = Y.encodeStateVector(mainDoc);
console.log('  Main state vector:', mainStateVector1.length, 'bytes');

// Get the initial state
const initialState = Y.encodeStateAsUpdate(mainDoc);
console.log('  Initial state size:', initialState.length, 'bytes');
console.log('');

// Step 2: Renderer loads the state (like in the real app)
const rendererDoc = new Y.Doc({ guid: 'default-note' });
const rendererContent = rendererDoc.getXmlFragment('content');

// Add UndoManager to match TipTap
const rendererUndoManager = new Y.UndoManager(rendererContent, {
  trackedOrigins: new Set(),
  captureTimeout: 500,
});

console.log('Renderer loads state:');
console.log('  Renderer clientID:', rendererDoc.clientID);

Y.applyUpdate(rendererDoc, initialState, 'load');

const rendererStateVector1 = Y.encodeStateVector(rendererDoc);
console.log('  After loading, renderer state vector:', rendererStateVector1.length, 'bytes');
console.log('  Renderer content preview:', rendererContent.toJSON().substring(0, 50) + '...');
console.log('');

// Step 3: Capture the update that TipTap generates after loading
console.log('Capturing updates from renderer after load:');
const capturedUpdates = [];
rendererDoc.on('update', (update, origin) => {
  console.log(`  Captured update: ${update.length} bytes, origin: ${origin || 'none'}`);
  capturedUpdates.push({ update, origin });
});

// Check if there ARE any updates after loading
// In my earlier test, there wasn't an automatic update after loading
// Let's see what the renderer's state vector is RIGHT NOW
const rendererStateVector2 = Y.encodeStateVector(rendererDoc);
console.log(
  '  Renderer state vector after UndoManager:',
  rendererStateVector2.length,
  'bytes, hex:',
  Array.from(rendererStateVector2)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);

// Compare with main
console.log(
  '  Main state vector:',
  mainStateVector1.length,
  'bytes, hex:',
  Array.from(mainStateVector1)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);
console.log('');

// The question: what creates the 769-byte update?
// Let's see if there are any pending updates or if making a transaction generates it
console.log('Checking if any pending updates exist...');
console.log('  Captured updates so far:', capturedUpdates.length);
console.log('');

// In the real app, the 769-byte update appears after TipTap is initialized
// This might be ProseMirror syncing its state with Y.js
// Let's check what updates TipTap's ySyncPlugin might generate

// TipTap's ySyncPlugin does:
// - Creates a ProseMirror state from the Y.Doc
// - Syncs any changes between ProseMirror and Y.js
// - This might involve recreating the document structure in a way that generates an update

// Let me try to simulate what might happen:
console.log('Simulating what might cause the 769-byte update...');

// One possibility: The renderer doc already HAS the content from loading,
// but some Y.js transaction might be replaying it or transforming it
// Check if encoding the current state as an update gives us a large update
const fullUpdate = Y.encodeStateAsUpdate(rendererDoc);
console.log('  Full state as update:', fullUpdate.length, 'bytes');

// That should match the initial state size since nothing has changed
// So where does the 769-byte update come from?

// Let me check if the update is related to some Y.js metadata or structure
// that gets added when the document is "touched" for the first time

// Actually, let me just make the renderer generate an update by doing SOMETHING
// and see what size it is
const para = rendererContent.get(0);
const textNode = para.get(0);

// Make a change and then undo it
textNode.insert(0, 'test');
textNode.delete(0, 4);

console.log('  After change+undo, captured updates:', capturedUpdates.length);
for (let i = 0; i < capturedUpdates.length; i++) {
  console.log(
    `    Update ${i + 1}: ${capturedUpdates[i].update.length} bytes, origin: ${capturedUpdates[i].origin}`
  );

  if (capturedUpdates[i].update.length > 100) {
    // Decode this one
    const decoded = Y.decodeUpdate(capturedUpdates[i].update);
    console.log(
      `    Decoded update ${i + 1} (first struct):`,
      JSON.stringify(
        decoded.structs[0],
        (key, value) => {
          if (typeof value === 'bigint') return value.toString();
          if (value instanceof Uint8Array) return `Uint8Array(${value.length})`;
          return value;
        },
        2
      )
    );
  }
}

const rendererStateVector3 = Y.encodeStateVector(rendererDoc);
console.log(
  '  Renderer state vector after changes:',
  rendererStateVector3.length,
  'bytes, hex:',
  Array.from(rendererStateVector3)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);

console.log('');
console.log('Now apply those updates to main and check its state vector:');
for (let i = 0; i < capturedUpdates.length; i++) {
  const beforeSV = Y.encodeStateVector(mainDoc);
  Y.applyUpdate(mainDoc, capturedUpdates[i].update, 'ipc');
  const afterSV = Y.encodeStateVector(mainDoc);

  console.log(`  After applying update ${i + 1}:`);
  console.log(
    `    Before: ${beforeSV.length} bytes, hex: ${Array.from(beforeSV)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(' ')}`
  );
  console.log(
    `    After: ${afterSV.length} bytes, hex: ${Array.from(afterSV)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join(' ')}`
  );
}

const finalMainSV = Y.encodeStateVector(mainDoc);
const finalRendererSV = Y.encodeStateVector(rendererDoc);
console.log('');
console.log('Final state vectors:');
console.log(
  '  Main:',
  finalMainSV.length,
  'bytes, hex:',
  Array.from(finalMainSV)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);
console.log(
  '  Renderer:',
  finalRendererSV.length,
  'bytes, hex:',
  Array.from(finalRendererSV)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);
console.log('  Match?', finalMainSV.length === finalRendererSV.length);

rendererUndoManager.destroy();

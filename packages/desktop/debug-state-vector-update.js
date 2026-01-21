/**
 * Test if applying updates from another doc correctly updates state vector
 */

const Y = require('yjs');

console.log('\n=== Testing State Vector Update on applyUpdate ===\n');

// Main creates initial content
const mainDoc = new Y.Doc({ guid: 'test-note' });
const mainContent = mainDoc.getXmlFragment('content');

// Add UndoManager to match our DocumentSnapshot
const mainUndoManager = new Y.UndoManager(mainContent, {
  trackedOrigins: new Set(),
  captureTimeout: 500,
});

console.log('Main creates welcome content:');
const p1 = new Y.XmlElement('paragraph');
const t1 = new Y.XmlText();
t1.insert(0, 'Welcome');
p1.insert(0, [t1]);
mainContent.insert(0, [p1]);

console.log('  Main clientID:', mainDoc.clientID);
const mainStateVector1 = Y.encodeStateVector(mainDoc);
console.log(
  '  Main state vector:',
  mainStateVector1.length,
  'bytes, hex:',
  Array.from(mainStateVector1)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);
console.log('');

// Renderer loads the state
const rendererDoc = new Y.Doc({ guid: 'test-note' });
const rendererContent = rendererDoc.getXmlFragment('content');

// Add UndoManager to match TipTap
const rendererUndoManager = new Y.UndoManager(rendererContent, {
  trackedOrigins: new Set(),
  captureTimeout: 500,
});

const initialState = Y.encodeStateAsUpdate(mainDoc);
Y.applyUpdate(rendererDoc, initialState, 'load');

console.log('Renderer loads state:');
console.log('  Renderer clientID:', rendererDoc.clientID);
const rendererStateVector1 = Y.encodeStateVector(rendererDoc);
console.log(
  '  Renderer state vector:',
  rendererStateVector1.length,
  'bytes, hex:',
  Array.from(rendererStateVector1)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);
console.log('');

// Renderer makes a change
console.log('Renderer types "Test":');
let rendererUpdate = null;
rendererDoc.on('update', (update, origin) => {
  console.log(`  [Renderer update event] size: ${update.length}, origin: ${origin || 'none'}`);
  rendererUpdate = update;
});

const para = rendererContent.get(0);
const textNode = para.get(0);
textNode.insert(0, 'Test ');

const rendererStateVector2 = Y.encodeStateVector(rendererDoc);
console.log(
  '  Renderer state vector after typing:',
  rendererStateVector2.length,
  'bytes, hex:',
  Array.from(rendererStateVector2)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);
console.log('  Renderer content:', rendererContent.toJSON());
console.log('');

// Main applies the update
console.log('Main applies update from renderer:');
console.log('  Update size:', rendererUpdate.length, 'bytes');
console.log(
  '  Main state vector BEFORE:',
  mainStateVector1.length,
  'bytes, hex:',
  Array.from(mainStateVector1)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);

let mainUpdateEvent = null;
mainDoc.on('update', (update, origin) => {
  console.log(`  [Main update event] size: ${update.length}, origin: ${origin || 'none'}`);
  mainUpdateEvent = { update, origin };
});

Y.applyUpdate(mainDoc, rendererUpdate, 'ipc');

const mainStateVector2 = Y.encodeStateVector(mainDoc);
console.log(
  '  Main state vector AFTER:',
  mainStateVector2.length,
  'bytes, hex:',
  Array.from(mainStateVector2)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);
console.log('  Main content:', mainContent.toJSON());
console.log('');

// Count clients
const countClients = (sv) => (sv.length > 0 ? sv[0] : 0);
console.log('Summary:');
console.log('  Renderer clients after typing:', countClients(rendererStateVector2));
console.log('  Main clients after applying update:', countClients(mainStateVector2));
console.log('  State vectors match?', mainStateVector2.length === rendererStateVector2.length);
console.log('');

if (mainStateVector2.length !== rendererStateVector2.length) {
  console.log('ERROR: State vectors should match after applying update!');
  console.log("This means main did NOT add renderer's client ID to its state vector.");
} else {
  console.log('SUCCESS: State vectors match - main correctly updated its state vector.');
}

// Check if main doc update event was triggered
if (mainUpdateEvent) {
  console.log('');
  console.log('Main doc "update" event was triggered:');
  console.log('  Event update size:', mainUpdateEvent.update.length);
  console.log('  Event origin:', mainUpdateEvent.origin);

  // Check if UndoManager captured it
  console.log('  Main UndoManager stack size:', mainUndoManager.undoStack.length);
}

mainUndoManager.destroy();
rendererUndoManager.destroy();

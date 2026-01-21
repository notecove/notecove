/**
 * Check if origin parameter affects state vector updates
 */

const Y = require('yjs');

console.log('\n=== Does origin parameter affect state vector updates? ===\n');

// Main creates content
const mainDoc = new Y.Doc({ guid: 'test' });
const mainContent = mainDoc.getXmlFragment('content');

const mainUndo = new Y.UndoManager(mainContent, {
  trackedOrigins: new Set(),
  captureTimeout: 500,
});

const p = new Y.XmlElement('paragraph');
const t = new Y.XmlText();
t.insert(0, 'Hello');
p.insert(0, [t]);
mainContent.insert(0, [p]);

console.log('Main creates content:');
console.log('  Main clientID:', mainDoc.clientID);
const mainSV1 = Y.encodeStateVector(mainDoc);
console.log('  State vector:', mainSV1.length, 'bytes, clients:', mainSV1[0]);
console.log('');

// Renderer loads and modifies
const rendererDoc = new Y.Doc({ guid: 'test' });
const rendererContent = rendererDoc.getXmlFragment('content');

const rendererUndo = new Y.UndoManager(rendererContent, {
  trackedOrigins: new Set(),
  captureTimeout: 500,
});

const initialState = Y.encodeStateAsUpdate(mainDoc);
Y.applyUpdate(rendererDoc, initialState);

console.log('Renderer loads state:');
console.log('  Renderer clientID:', rendererDoc.clientID);
const rendererSV1 = Y.encodeStateVector(rendererDoc);
console.log('  State vector after load:', rendererSV1.length, 'bytes, clients:', rendererSV1[0]);
console.log('');

// Renderer makes a change
let rendererUpdate = null;
rendererDoc.on('update', (update) => {
  rendererUpdate = update;
});

const para = rendererContent.get(0);
const text = para.get(0);
text.insert(text.length, ' World');

console.log('Renderer adds " World":');
const rendererSV2 = Y.encodeStateVector(rendererDoc);
console.log('  State vector after change:', rendererSV2.length, 'bytes, clients:', rendererSV2[0]);
console.log('  Update size:', rendererUpdate.length, 'bytes');
console.log('');

// Test 1: Apply with NO origin
const test1Doc = new Y.Doc({ guid: 'test' });
const test1Content = test1Doc.getXmlFragment('content');
const test1Undo = new Y.UndoManager(test1Content, {
  trackedOrigins: new Set(),
  captureTimeout: 500,
});

Y.applyUpdate(test1Doc, initialState);
const test1SV1 = Y.encodeStateVector(test1Doc);

Y.applyUpdate(test1Doc, rendererUpdate); // NO origin

const test1SV2 = Y.encodeStateVector(test1Doc);
console.log('Test 1: Apply update with NO origin');
console.log('  Before:', test1SV1.length, 'bytes, clients:', test1SV1[0]);
console.log('  After:', test1SV2.length, 'bytes, clients:', test1SV2[0]);
console.log('');

// Test 2: Apply with origin='ipc'
const test2Doc = new Y.Doc({ guid: 'test' });
const test2Content = test2Doc.getXmlFragment('content');
const test2Undo = new Y.UndoManager(test2Content, {
  trackedOrigins: new Set(),
  captureTimeout: 500,
});

Y.applyUpdate(test2Doc, initialState);
const test2SV1 = Y.encodeStateVector(test2Doc);

Y.applyUpdate(test2Doc, rendererUpdate, 'ipc'); // origin='ipc'

const test2SV2 = Y.encodeStateVector(test2Doc);
console.log('Test 2: Apply update with origin="ipc"');
console.log('  Before:', test2SV1.length, 'bytes, clients:', test2SV1[0]);
console.log('  After:', test2SV2.length, 'bytes, clients:', test2SV2[0]);
console.log('');

// Test 3: Apply with origin={some: 'object'}
const test3Doc = new Y.Doc({ guid: 'test' });
const test3Content = test3Doc.getXmlFragment('content');
const test3Undo = new Y.UndoManager(test3Content, {
  trackedOrigins: new Set(),
  captureTimeout: 500,
});

Y.applyUpdate(test3Doc, initialState);
const test3SV1 = Y.encodeStateVector(test3Doc);

Y.applyUpdate(test3Doc, rendererUpdate, { some: 'object' }); // origin=object

const test3SV2 = Y.encodeStateVector(test3Doc);
console.log('Test 3: Apply update with origin={some: "object"}');
console.log('  Before:', test3SV1.length, 'bytes, clients:', test3SV1[0]);
console.log('  After:', test3SV2.length, 'bytes, clients:', test3SV2[0]);
console.log('');

console.log('RESULT:');
if (test1SV2[0] === test2SV2[0] && test2SV2[0] === test3SV2[0]) {
  console.log('  Origin parameter does NOT affect state vector updates!');
  console.log('  All tests resulted in', test1SV2[0], 'clients');
} else {
  console.log('  Origin parameter DOES affect state vector updates!');
  console.log('  Test 1:', test1SV2[0], 'clients');
  console.log('  Test 2:', test2SV2[0], 'clients');
  console.log('  Test 3:', test3SV2[0], 'clients');
}

mainUndo.destroy();
rendererUndo.destroy();
test1Undo.destroy();
test2Undo.destroy();
test3Undo.destroy();

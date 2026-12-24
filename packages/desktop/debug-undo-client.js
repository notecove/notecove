/**
 * Check if UndoManager creates a second client
 */

const Y = require('yjs');

console.log('\n=== Does UndoManager create a second client? ===\n');

const doc1 = new Y.Doc({ guid: 'test' });
const content1 = doc1.getXmlFragment('content');

console.log('Doc without UndoManager:');
console.log('  doc.clientID:', doc1.clientID);

const p = new Y.XmlElement('paragraph');
const t = new Y.XmlText();
t.insert(0, 'Hello');
p.insert(0, [t]);
content1.insert(0, [p]);

const sv1 = Y.encodeStateVector(doc1);
console.log('  State vector:', sv1.length, 'bytes, clients:', sv1[0] || 0);
console.log('');

const doc2 = new Y.Doc({ guid: 'test2' });
const content2 = doc2.getXmlFragment('content');

console.log('Doc with UndoManager:');
console.log('  doc.clientID:', doc2.clientID);

const undo = new Y.UndoManager(content2, {
  trackedOrigins: new Set(),
  captureTimeout: 500,
});

console.log('  Created UndoManager');

const p2 = new Y.XmlElement('paragraph');
const t2 = new Y.XmlText();
t2.insert(0, 'Hello');
p2.insert(0, [t2]);
content2.insert(0, [p2]);

const sv2 = Y.encodeStateVector(doc2);
console.log('  State vector:', sv2.length, 'bytes, clients:', sv2[0] || 0);
console.log('');

console.log('Checking UndoManager internals:');
// @ts-ignore - accessing internal property
if (undo.doc) {
  console.log('  UndoManager.doc:', undo.doc === doc2);
  console.log('  UndoManager.doc.clientID:', undo.doc.clientID);
}

// Check if UndoManager has its own client ID
console.log('  Checking if UndoManager creates internal Y.js types...');

// UndoManager creates internal AbstractType structures for tracking undo/redo
// Let's see if those have their own client IDs

// Actually, let me just compare the state vectors byte by byte
console.log('');
console.log('Comparing state vectors:');
console.log(
  '  Without UndoManager:',
  Array.from(sv1)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);
console.log(
  '  With UndoManager:',
  Array.from(sv2)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
);

if (sv1.length === sv2.length && sv1[0] === sv2[0]) {
  console.log('  Result: Same number of clients!');
  console.log('  UndoManager does NOT create a second client.');
} else {
  console.log('  Result: DIFFERENT!');
  console.log('  UndoManager DOES affect the state vector.');
}

undo.destroy();

/**
 * Simple test to understand Y.js GUID and client ID behavior
 */

const Y = require('yjs');

console.log('\n=== Test 1: Two Y.Docs with same GUID ===');
const doc1 = new Y.Doc({ guid: 'test-note' });
const doc2 = new Y.Doc({ guid: 'test-note' });

console.log('Doc1 GUID:', doc1.guid);
console.log('Doc1 clientID:', doc1.clientID);
console.log('Doc2 GUID:', doc2.guid);
console.log('Doc2 clientID:', doc2.clientID);
console.log('Client IDs match?', doc1.clientID === doc2.clientID);

console.log('\n=== Test 2: Applying updates between docs with same GUID ===');
const content1 = doc1.getXmlFragment('content');
const para1 = new Y.XmlElement('paragraph');
const text1 = new Y.XmlText();
text1.insert(0, 'Hello from doc1');
para1.insert(0, [text1]);
content1.insert(0, [para1]);

console.log('Doc1 content:', content1.toJSON());

// Get the update from doc1
const update = Y.encodeStateAsUpdate(doc1);
console.log('Update size:', update.length, 'bytes');

// Apply to doc2
Y.applyUpdate(doc2, update);

const content2 = doc2.getXmlFragment('content');
console.log('Doc2 content after applying update:', content2.toJSON());

console.log('\n=== Test 3: Making changes in doc2 and syncing back ===');
const para2 = content2.get(0);
const text2 = para2.get(0);
text2.insert(text2.length, ' and doc2');

console.log('Doc2 content after edit:', content2.toJSON());

// Get update from doc2
const update2 = Y.encodeStateAsUpdate(doc2);
console.log('Update2 size:', update2.length, 'bytes');

// Apply to doc1
Y.applyUpdate(doc1, update2);
console.log('Doc1 content after applying update2:', content1.toJSON());

console.log('\n=== Test 4: Simulating renderer->main flow ===');
// Simulate renderer
const rendererDoc = new Y.Doc({ guid: 'test-note-2' });
const rendererContent = rendererDoc.getXmlFragment('content');
console.log('Renderer doc created - GUID:', rendererDoc.guid, 'clientID:', rendererDoc.clientID);

// Simulate main
const mainDoc = new Y.Doc({ guid: 'test-note-2' });
const mainContent = mainDoc.getXmlFragment('content');
console.log('Main doc created - GUID:', mainDoc.guid, 'clientID:', mainDoc.clientID);

// Renderer types something
const p = new Y.XmlElement('paragraph');
const t = new Y.XmlText();
t.insert(0, 'Test content from renderer');
p.insert(0, [t]);
rendererContent.insert(0, [p]);

console.log('Renderer content:', rendererContent.toJSON());

// Send update to main
const rendererUpdate = Y.encodeStateAsUpdate(rendererDoc);
console.log('Renderer update size:', rendererUpdate.length, 'bytes');

Y.applyUpdate(mainDoc, rendererUpdate);
console.log('Main content after update:', mainContent.toJSON());

// Extract text from main
let mainText = '';
mainContent.forEach((item) => {
  if (item instanceof Y.XmlElement) {
    item.forEach((child) => {
      if (child instanceof Y.XmlText) {
        mainText += child.toString();
      }
    });
  }
});
console.log('Main extracted text:', mainText);
console.log('SUCCESS?', mainText === 'Test content from renderer');

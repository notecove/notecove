/**
 * Reproduce the yDoc divergence issue
 */

const Y = require('yjs');

console.log('\n=== Reproducing the divergence issue ===\n');

// Simulating renderer and main with same GUID
const rendererDoc = new Y.Doc({ guid: 'default-note' });
const mainDoc = new Y.Doc({ guid: 'default-note' });

console.log('Renderer clientID:', rendererDoc.clientID);
console.log('Main clientID:', mainDoc.clientID);
console.log('GUIDs match?', rendererDoc.guid === mainDoc.guid);
console.log('Client IDs match?', rendererDoc.clientID === mainDoc.clientID, '\n');

// Get the content fragments
const rendererContent = rendererDoc.getXmlFragment('content');
const mainContent = mainDoc.getXmlFragment('content');

// Step 1: Both start with welcome content (simulating)
console.log('Step 1: Adding welcome content to both docs');
const p1 = new Y.XmlElement('paragraph');
const t1 = new Y.XmlText();
t1.insert(0, 'Welcome to NoteCove');
p1.insert(0, [t1]);
rendererContent.insert(0, [p1]);

// Get the update and apply to main
const welcomeUpdate = Y.encodeStateAsUpdate(rendererDoc);
Y.applyUpdate(mainDoc, welcomeUpdate);

console.log('Renderer content:', rendererContent.toJSON());
console.log('Main content:', mainContent.toJSON());
console.log('');

// Step 2: User deletes all content in renderer (simulating TipTap's behavior)
console.log('Step 2: User deletes all content in renderer');
// TipTap/ProseMirror might keep the paragraph but delete the text
// Let me try deleting just the text content
const existingPara = rendererContent.get(0);
const existingText = existingPara.get(0);
existingText.delete(0, existingText.length);

// The delete triggers an update event
const deleteUpdate = Y.encodeStateAsUpdate(rendererDoc);
console.log('Delete update size:', deleteUpdate.length, 'bytes');
console.log('Renderer content after delete:', rendererContent.toJSON());

// Apply delete to main
Y.applyUpdate(mainDoc, deleteUpdate);
console.log('Main content after delete:', mainContent.toJSON());
console.log('');

// Step 3: User types into the existing paragraph
console.log('Step 3: User types into existing paragraph');
// Get the existing (now empty) paragraph and text
const para = rendererContent.get(0);
const textNode = para.get(0);

// Now user types
textNode.insert(0, 'T');
const typingUpdate1 = Y.encodeStateAsUpdate(rendererDoc);

textNode.insert(1, 'e');
const typingUpdate2 = Y.encodeStateAsUpdate(rendererDoc);

textNode.insert(2, 's');
const typingUpdate3 = Y.encodeStateAsUpdate(rendererDoc);

textNode.insert(3, 't');
const typingUpdate4 = Y.encodeStateAsUpdate(rendererDoc);

console.log('Renderer content after typing "Test":', rendererContent.toJSON());

// Apply typing updates to main
console.log('\nApplying typing updates to main:');
Y.applyUpdate(mainDoc, typingUpdate1);
console.log('After update 1:', mainContent.toJSON());

Y.applyUpdate(mainDoc, typingUpdate2);
console.log('After update 2:', mainContent.toJSON());

Y.applyUpdate(mainDoc, typingUpdate3);
console.log('After update 3:', mainContent.toJSON());

Y.applyUpdate(mainDoc, typingUpdate4);
console.log('After update 4:', mainContent.toJSON());

// Extract text to verify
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

console.log('\nFinal main text:', mainText);
console.log('SUCCESS?', mainText === 'Test');

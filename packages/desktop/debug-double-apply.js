/**
 * Test if applying the same update twice causes divergence
 */

const Y = require('yjs');

console.log('\n=== Testing double-apply of delete update ===\n');

// Simulating renderer and main with same GUID
const rendererDoc = new Y.Doc({ guid: 'default-note' });
const mainDoc = new Y.Doc({ guid: 'default-note' });

const rendererContent = rendererDoc.getXmlFragment('content');
const mainContent = mainDoc.getXmlFragment('content');

// Start with welcome content
const p1 = new Y.XmlElement('paragraph');
const t1 = new Y.XmlText();
t1.insert(0, 'Welcome to NoteCove');
p1.insert(0, [t1]);
rendererContent.insert(0, [p1]);

const welcomeUpdate = Y.encodeStateAsUpdate(rendererDoc);
Y.applyUpdate(mainDoc, welcomeUpdate);

console.log('Initial state:');
console.log('  Renderer:', rendererContent.toJSON());
console.log('  Main:', mainContent.toJSON());
console.log('');

// User deletes text - this is handled by TipTap's Collaboration extension
// which updates the yDoc
const existingPara = rendererContent.get(0);
const existingText = existingPara.get(0);
let deleteUpdate;

rendererDoc.on('update', (update) => {
  console.log(`[Renderer] update event: ${update.length} bytes`);
  deleteUpdate = update;
});

existingText.delete(0, existingText.length);

console.log('After TipTap deletes text in renderer:');
console.log('  Renderer:', rendererContent.toJSON());
console.log('');

// Send delete update to main
console.log('Applying delete update to main:');
Y.applyUpdate(mainDoc, deleteUpdate);
console.log('  Main:', mainContent.toJSON());
console.log('');

// Main broadcasts delete update back to renderer
// In my earlier change, I disabled bounce-back prevention, so it applies
console.log('Applying delete update AGAIN to renderer (bounce-back):');
console.log('  Renderer before:', rendererContent.toJSON());
Y.applyUpdate(rendererDoc, deleteUpdate, 'remote');
console.log('  Renderer after:', rendererContent.toJSON());
console.log('');

// Now check if they're still in sync
console.log('Checking if docs are in sync:');
const rendererState = Y.encodeStateAsUpdate(rendererDoc);
const mainState = Y.encodeStateAsUpdate(mainDoc);
console.log('  Renderer state size:', rendererState.length);
console.log('  Main state size:', mainState.length);
console.log('  States match?', rendererState.length === mainState.length);
console.log('');

// Now user types
console.log('User types "Test":');
const para = rendererContent.get(0);
const textNode = para.get(0);

const typingUpdates = [];
rendererDoc.on('update', (update) => {
  typingUpdates.push(update);
});

textNode.insert(0, 'T');
textNode.insert(1, 'e');
textNode.insert(2, 's');
textNode.insert(3, 't');

console.log('  Renderer:', rendererContent.toJSON());
console.log('');

// Apply typing updates to main
console.log('Applying typing updates to main:');
for (let i = 0; i < typingUpdates.length; i++) {
  const update = typingUpdates[i];
  let textBefore = '';
  mainContent.forEach((item) => {
    if (item instanceof Y.XmlElement) {
      item.forEach((child) => {
        if (child instanceof Y.XmlText) {
          textBefore += child.toString();
        }
      });
    }
  });

  Y.applyUpdate(mainDoc, update);

  let textAfter = '';
  mainContent.forEach((item) => {
    if (item instanceof Y.XmlElement) {
      item.forEach((child) => {
        if (child instanceof Y.XmlText) {
          textAfter += child.toString();
        }
      });
    }
  });

  console.log(`  Update ${i + 1}: "${textBefore}" → "${textAfter}"`);
}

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

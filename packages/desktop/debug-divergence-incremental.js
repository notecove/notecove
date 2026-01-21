/**
 * Reproduce the yDoc divergence issue using incremental updates
 */

const Y = require('yjs');

console.log('\n=== Reproducing the divergence issue with incremental updates ===\n');

// Simulating renderer and main with same GUID
const rendererDoc = new Y.Doc({ guid: 'default-note' });
const mainDoc = new Y.Doc({ guid: 'default-note' });

console.log('Renderer clientID:', rendererDoc.clientID);
console.log('Main clientID:', mainDoc.clientID);
console.log('');

// Collect incremental updates from renderer
const rendererUpdates = [];
rendererDoc.on('update', (update, origin) => {
  console.log(`[Renderer] update event: size=${update.length}, origin=${origin}`);
  rendererUpdates.push(update);
});

// Get the content fragments
const rendererContent = rendererDoc.getXmlFragment('content');
const mainContent = mainDoc.getXmlFragment('content');

// Step 1: Both start with welcome content
console.log('Step 1: Adding welcome content to renderer');
const p1 = new Y.XmlElement('paragraph');
const t1 = new Y.XmlText();
t1.insert(0, 'Welcome to NoteCove');
p1.insert(0, [t1]);
rendererContent.insert(0, [p1]);

// Apply all updates to main
console.log('\nApplying welcome updates to main:');
for (const update of rendererUpdates) {
  Y.applyUpdate(mainDoc, update);
}
rendererUpdates.length = 0;

console.log('Renderer content:', rendererContent.toJSON());
console.log('Main content:', mainContent.toJSON());
console.log('');

// Step 2: User deletes all text (keeping paragraph)
console.log('Step 2: User deletes text content in renderer');
const existingPara = rendererContent.get(0);
const existingText = existingPara.get(0);
existingText.delete(0, existingText.length);

// Apply delete update to main
console.log('\nApplying delete update to main:');
for (const update of rendererUpdates) {
  console.log(`Applying update: ${update.length} bytes`);
  Y.applyUpdate(mainDoc, update);
}
rendererUpdates.length = 0;

console.log('Renderer content after delete:', rendererContent.toJSON());
console.log('Main content after delete:', mainContent.toJSON());
console.log('Renderer fragment length:', rendererContent.length);
console.log('Main fragment length:', mainContent.length);
console.log('');

// Step 3: User types into existing paragraph
console.log('Step 3: User types "Test" into existing paragraph');
const para = rendererContent.get(0);
const textNode = para.get(0);

textNode.insert(0, 'T');
textNode.insert(1, 'e');
textNode.insert(2, 's');
textNode.insert(3, 't');

console.log('Renderer content after typing:', rendererContent.toJSON());

// Apply typing updates to main one by one
console.log('\nApplying typing updates to main:');
for (let i = 0; i < rendererUpdates.length; i++) {
  const update = rendererUpdates[i];
  console.log(`Applying typing update ${i + 1}: ${update.length} bytes`);

  // Check content before applying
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

  // Check content after applying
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

  console.log(`  Before: "${textBefore}", After: "${textAfter}"`);
}

// Extract final text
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

console.log('\nFinal renderer text:', textNode.toString());
console.log('Final main text:', mainText);
console.log('SUCCESS?', mainText === 'Test');

/**
 * Decode Y.js updates to understand what they contain
 */

const Y = require('yjs');
const { decodeUpdate } = require('yjs');

// Read the update bytes from a test run
// This will help us understand what's in the typing updates that don't apply

console.log('\n=== Understanding Y.js update structure ===\n');

// Simulate the exact scenario from the test
const rendererDoc = new Y.Doc({ guid: 'default-note' });
const mainDoc = new Y.Doc({ guid: 'default-note' });

const rendererContent = rendererDoc.getXmlFragment('content');
const mainContent = mainDoc.getXmlFragment('content');

// Step 1: Add welcome content
const p1 = new Y.XmlElement('paragraph');
const t1 = new Y.XmlText();
t1.insert(0, 'Welcome to NoteCove');
p1.insert(0, [t1]);
rendererContent.insert(0, [p1]);

const welcomeUpdate = Y.encodeStateAsUpdate(rendererDoc);
Y.applyUpdate(mainDoc, welcomeUpdate);

console.log('Initial state:');
console.log('  Renderer doc.clientID:', rendererDoc.clientID);
console.log('  Main doc.clientID:', mainDoc.clientID);
console.log('');

// Step 2: Delete text content
const updates = [];
rendererDoc.on('update', (update) => {
  updates.push({ type: 'delete', update });
});

const existingPara = rendererContent.get(0);
const existingText = existingPara.get(0);
existingText.delete(0, existingText.length);

console.log('After delete:');
console.log('  Delete update size:', updates[0].update.length);

// Apply to main
Y.applyUpdate(mainDoc, updates[0].update);
updates.length = 0;

// Step 3: Type - but capture each update separately
rendererDoc.on('update', (update) => {
  updates.push(update);
});

const para = rendererContent.get(0);
const textNode = para.get(0);

// Get text node internal ID
// @ts-ignore
const rendererTextId = textNode?._item?.id;
console.log(
  '  Renderer text node ID: client=',
  rendererTextId?.client,
  'clock=',
  rendererTextId?.clock
);

// Get main text node internal ID
const mainPara = mainContent.get(0);
const mainTextNode = mainPara.get(0);
// @ts-ignore
const mainTextId = mainTextNode?._item?.id;
console.log('  Main text node ID: client=', mainTextId?.client, 'clock=', mainTextId?.clock);
console.log('');

textNode.insert(0, 'T');

console.log('After typing "T":');
console.log('  Renderer content:', rendererContent.toJSON());
console.log('  Update size:', updates[0].length, 'bytes');

// Inspect the update structure
const decoded = Y.decodeUpdate(updates[0]);
console.log(
  '  Decoded update:',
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

// Apply to main
console.log('\nApplying to main:');
console.log('  Main content before:', mainContent.toJSON());

// Get the state vectors before applying
const rendererStateVector = Y.encodeStateVector(rendererDoc);
const mainStateVector = Y.encodeStateVector(mainDoc);
console.log('  Renderer state vector size:', rendererStateVector.length);
console.log('  Main state vector size:', mainStateVector.length);

Y.applyUpdate(mainDoc, updates[0]);
console.log('  Main content after:', mainContent.toJSON());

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

console.log('  Main text:', mainText);
console.log('  SUCCESS?', mainText === 'T');

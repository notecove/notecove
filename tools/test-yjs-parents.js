#!/usr/bin/env node
/**
 * Test script to investigate NULL parent references in Y.js updates
 */

import * as Y from 'yjs';

console.log('Testing Y.js parent references for formatted text\n');

// Create a doc with content
const doc = new Y.Doc();
const fragment = doc.getXmlFragment('content');

// Approach 1: Create XmlText, populate, then insert (y-prosemirror style)
console.log('=== Approach 1: Populate before insert ===');
const text1 = new Y.XmlText();
text1.applyDelta([
  { insert: 'plain ' },
  { insert: 'bold', attributes: { bold: {} } },
  { insert: ' more' },
]);

// Insert the populated text
doc.transact(() => {
  fragment.insert(0, [text1]);
});

// Encode and decode the update
const update1 = Y.encodeStateAsUpdate(doc);
const decoded1 = Y.decodeUpdate(update1);

console.log(`Update size: ${update1.length} bytes`);
console.log(`Structs: ${decoded1.structs.length}`);
decoded1.structs.forEach((struct, i) => {
  if (struct.content && struct.content.str) {
    const hasParent = struct.parent !== null;
    console.log(
      `  Struct ${i}: parent=${hasParent ? 'YES' : 'NULL'}, content="${struct.content.str}"`
    );
  }
});

// Create another doc for comparison
const doc2 = new Y.Doc();
const fragment2 = doc2.getXmlFragment('content');

// Approach 2: Insert XmlText first, then populate (old approach)
console.log('\n=== Approach 2: Insert before populate ===');
const text2 = new Y.XmlText();
doc2.transact(() => {
  fragment2.insert(0, [text2]);
  text2.applyDelta([
    { insert: 'plain ' },
    { insert: 'bold', attributes: { bold: {} } },
    { insert: ' more' },
  ]);
});

const update2 = Y.encodeStateAsUpdate(doc2);
const decoded2 = Y.decodeUpdate(update2);

console.log(`Update size: ${update2.length} bytes`);
console.log(`Structs: ${decoded2.structs.length}`);
decoded2.structs.forEach((struct, i) => {
  if (struct.content && struct.content.str) {
    const hasParent = struct.parent !== null;
    console.log(
      `  Struct ${i}: parent=${hasParent ? 'YES' : 'NULL'}, content="${struct.content.str}"`
    );
  }
});

// Approach 3: Simulate typing (what TipTap does)
console.log('\n=== Approach 3: Simulating typing ===');
const doc3 = new Y.Doc();
const fragment3 = doc3.getXmlFragment('content');

// First create empty paragraph with XmlText
doc3.transact(() => {
  const para = new Y.XmlElement('paragraph');
  const text = new Y.XmlText();
  para.insert(0, [text]);
  fragment3.insert(0, [para]);
});

// Now simulate typing
const para3 = fragment3.get(0);
const text3 = para3.get(0);

doc3.transact(() => {
  text3.insert(0, 'T');
});
doc3.transact(() => {
  text3.insert(1, 'E');
});
doc3.transact(() => {
  text3.insert(2, 'S');
});
doc3.transact(() => {
  text3.insert(3, 'T');
});

const update3 = Y.encodeStateAsUpdate(doc3);
const decoded3 = Y.decodeUpdate(update3);

console.log(`Update size: ${update3.length} bytes`);
console.log(`Structs: ${decoded3.structs.length}`);
decoded3.structs.forEach((struct, i) => {
  if (struct.content && struct.content.str) {
    const hasParent = struct.parent !== null;
    console.log(
      `  Struct ${i}: parent=${hasParent ? 'YES' : 'NULL'}, content="${struct.content.str}"`
    );
  }
});

// Approach 4: Using separate insert calls instead of applyDelta
console.log('\n=== Approach 4: Separate inserts instead of applyDelta ===');
const doc4 = new Y.Doc();
const fragment4 = doc4.getXmlFragment('content');

const text4 = new Y.XmlText();
doc4.transact(() => {
  fragment4.insert(0, [text4]);
});

// Insert text segments separately with formatting
doc4.transact(() => {
  text4.insert(0, 'plain ', {});
  text4.insert(6, 'bold', { bold: {} });
  text4.insert(10, ' more', {});
});

const update4 = Y.encodeStateAsUpdate(doc4);
const decoded4 = Y.decodeUpdate(update4);

console.log(`Update size: ${update4.length} bytes`);
console.log(`Structs: ${decoded4.structs.length}`);
decoded4.structs.forEach((struct, i) => {
  if (struct.content && struct.content.str) {
    const hasParent = struct.parent !== null;
    console.log(
      `  Struct ${i}: parent=${hasParent ? 'YES' : 'NULL'}, content="${struct.content.str}"`
    );
  }
});

// Approach 5: Using insert with format separately
console.log('\n=== Approach 5: Insert all, then format ===');
const doc5 = new Y.Doc();
const fragment5 = doc5.getXmlFragment('content');

const text5 = new Y.XmlText();
doc5.transact(() => {
  fragment5.insert(0, [text5]);
});

// Insert all text first, then apply formatting
doc5.transact(() => {
  text5.insert(0, 'plain bold more');
});
doc5.transact(() => {
  text5.format(6, 4, { bold: {} }); // Format "bold"
});

const update5 = Y.encodeStateAsUpdate(doc5);
const decoded5 = Y.decodeUpdate(update5);

console.log(`Update size: ${update5.length} bytes`);
console.log(`Structs: ${decoded5.structs.length}`);
decoded5.structs.forEach((struct, i) => {
  if (struct.content && struct.content.str) {
    const hasParent = struct.parent !== null;
    console.log(
      `  Struct ${i}: parent=${hasParent ? 'YES' : 'NULL'}, content="${struct.content.str}"`
    );
  }
});

// Approach 6: Typing with formatting changes (what TipTap does)
console.log('\n=== Approach 6: Typing with formatting toggle ===');
const doc6 = new Y.Doc();
const fragment6 = doc6.getXmlFragment('content');

const para6 = new Y.XmlElement('paragraph');
const text6 = new Y.XmlText();
doc6.transact(() => {
  para6.insert(0, [text6]);
  fragment6.insert(0, [para6]);
});

// Type some plain text
doc6.transact(() => {
  text6.insert(0, 'p');
});
doc6.transact(() => {
  text6.insert(1, 'l');
});
doc6.transact(() => {
  text6.insert(2, 'a');
});
doc6.transact(() => {
  text6.insert(3, 'i');
});
doc6.transact(() => {
  text6.insert(4, 'n');
});
doc6.transact(() => {
  text6.insert(5, ' ');
});
// Now type bold text
doc6.transact(() => {
  text6.insert(6, 'b', { bold: {} });
});
doc6.transact(() => {
  text6.insert(7, 'o', { bold: {} });
});
doc6.transact(() => {
  text6.insert(8, 'l', { bold: {} });
});
doc6.transact(() => {
  text6.insert(9, 'd', { bold: {} });
});
// Back to plain
doc6.transact(() => {
  text6.insert(10, ' ');
});
doc6.transact(() => {
  text6.insert(11, 'm');
});
doc6.transact(() => {
  text6.insert(12, 'o');
});
doc6.transact(() => {
  text6.insert(13, 'r');
});
doc6.transact(() => {
  text6.insert(14, 'e');
});

const update6 = Y.encodeStateAsUpdate(doc6);
const decoded6 = Y.decodeUpdate(update6);

console.log(`Update size: ${update6.length} bytes`);
console.log(`Structs: ${decoded6.structs.length}`);
decoded6.structs.forEach((struct, i) => {
  if (struct.content && struct.content.str) {
    const hasParent = struct.parent !== null;
    console.log(
      `  Struct ${i}: parent=${hasParent ? 'YES' : 'NULL'}, content="${struct.content.str}"`
    );
  }
});

console.log('\n=== Summary ===');
console.log('The NULL parent issue may be a fundamental Y.js behavior for text Items.');
console.log('Only the first Item in a Y.XmlText gets a direct parent reference.');

/**
 * Test to debug the Y.js encode/decode issue
 */

import * as Y from 'yjs';

describe('Y.js encode/decode roundtrip', () => {
  it('should preserve content through multi-stage encode/decode', () => {
    // Simulate instance 1: create content and encode updates
    const doc1 = new Y.Doc({ guid: 'test-note' });
    const content1 = doc1.getXmlFragment('content');

    // Add some content (like TipTap would)
    const para = new Y.XmlElement('paragraph');
    const text = new Y.XmlText();
    text.insert(0, 'Test content');
    para.insert(0, [text]);
    content1.insert(0, [para]);

    console.log('Doc1 content length:', content1.length);
    expect(content1.length).toBe(1);

    // Encode the state
    const encodedState = Y.encodeStateAsUpdate(doc1);
    console.log('Encoded state length:', encodedState.length);

    // Simulate instance 2: create new doc WITHOUT guid and apply updates
    // (This is what NoteStorageManager.loadNote does)
    const doc2 = new Y.Doc(); // No GUID!
    Y.applyUpdate(doc2, encodedState);

    const content2 = doc2.getXmlFragment('content');
    console.log('Doc2 content length:', content2.length);
    expect(content2.length).toBe(1);

    // Now re-encode and apply to new doc WITH guid
    // (This is what DocumentSnapshot.fromStorage does)
    const reEncodedState = Y.encodeStateAsUpdate(doc2);
    console.log('Re-encoded state length:', reEncodedState.length);

    const doc3 = new Y.Doc({ guid: 'test-note' }); // With GUID
    Y.applyUpdate(doc3, reEncodedState);

    const content3 = doc3.getXmlFragment('content');
    console.log('Doc3 content length:', content3.length);
    expect(content3.length).toBe(1);

    // Check content
    const firstChild = content3.get(0) as Y.XmlElement;
    expect(firstChild).toBeDefined();
    console.log('Doc3 first child type:', firstChild?.constructor.name);

    const innerText = firstChild.get(0) as Y.XmlText;
    console.log('Doc3 inner text:', innerText?.toString());
    expect(innerText.toString()).toBe('Test content');
  });

  it('should preserve content when applying cumulative updates from log file', () => {
    // Simulate renderer creating updates one by one (like typing)
    const rendererDoc = new Y.Doc({ guid: 'test-note' });
    const rendererContent = rendererDoc.getXmlFragment('content');

    // Collect all updates
    const updates: Uint8Array[] = [];
    rendererDoc.on('update', (update: Uint8Array) => {
      updates.push(update);
    });

    // Type 'Hello' character by character (simplified simulation)
    const para = new Y.XmlElement('paragraph');
    rendererContent.insert(0, [para]);

    const text = new Y.XmlText();
    para.insert(0, [text]);

    text.insert(0, 'H');
    text.insert(1, 'e');
    text.insert(2, 'l');
    text.insert(3, 'l');
    text.insert(4, 'o');

    console.log('Collected', updates.length, 'updates');

    // Now simulate loading from log file
    // 1. Create fresh doc (like NoteStorageManager.loadNote)
    const loadedDoc = new Y.Doc();

    // 2. Apply each update
    for (const update of updates) {
      Y.applyUpdate(loadedDoc, update);
    }

    // 3. Check content
    const loadedContent = loadedDoc.getXmlFragment('content');
    console.log('Loaded doc content length:', loadedContent.length);
    expect(loadedContent.length).toBe(1);

    const loadedPara = loadedContent.get(0) as Y.XmlElement;
    const loadedText = loadedPara.get(0) as Y.XmlText;
    console.log('Loaded text:', loadedText.toString());
    expect(loadedText.toString()).toBe('Hello');

    // 4. Re-encode for DocumentSnapshot.fromStorage
    const reEncoded = Y.encodeStateAsUpdate(loadedDoc);

    const finalDoc = new Y.Doc({ guid: 'test-note' });
    Y.applyUpdate(finalDoc, reEncoded);

    const finalContent = finalDoc.getXmlFragment('content');
    console.log('Final doc content length:', finalContent.length);
    expect(finalContent.length).toBe(1);

    const finalPara = finalContent.get(0) as Y.XmlElement;
    const finalText = finalPara.get(0) as Y.XmlText;
    console.log('Final text:', finalText.toString());
    expect(finalText.toString()).toBe('Hello');
  });
});

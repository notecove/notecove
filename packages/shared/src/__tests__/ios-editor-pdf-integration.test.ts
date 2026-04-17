/**
 * @jest-environment jsdom
 *
 * iOS Editor PDF Integration Tests
 *
 * Verifies that:
 * 1. NotecovePDF is registered in the iOS editor extensions array
 * 2. loadFromYjs preserves a notecovePdf node (does not corrupt CRDT) for
 *    both 'task' and 'note' item types
 */

import * as Y from 'yjs';
import { NoteCoveEditor } from '../ios-editor/editor';
import { uint8ArrayToBase64 } from '../ios-editor/utils';

function createYjsStateWithPDFNode(): Uint8Array {
  const tempDoc = new Y.Doc();
  const fragment = tempDoc.getXmlFragment('content');

  const pdfElement = new Y.XmlElement('notecovePdf');
  pdfElement.setAttribute('attachmentId', 'testattachmentid12345678');
  pdfElement.setAttribute('sdId', 'test-sd-id');
  pdfElement.setAttribute('filename', 'test.pdf');
  pdfElement.setAttribute('pageCount', '5');

  fragment.insert(0, [pdfElement]);
  return Y.encodeStateAsUpdate(tempDoc);
}

describe('iOS Editor PDF Integration', () => {
  beforeEach(() => {
    const container = document.createElement('div');
    container.id = 'editor';
    document.body.appendChild(container);
    NoteCoveEditor.init('editor');
  });

  afterEach(() => {
    NoteCoveEditor.destroy();
    document.body.innerHTML = '';
  });

  it('preserves notecovePdf node when loading a task doc via loadFromYjs', () => {
    const state = createYjsStateWithPDFNode();
    const base64 = uint8ArrayToBase64(state);

    const result = NoteCoveEditor.loadFromYjs('note-id-task', base64, false, 'task');
    expect(result).toBe(true);

    let foundPDF = false;
    NoteCoveEditor.editor!.state.doc.descendants((node) => {
      if (node.type.name === 'notecovePdf') foundPDF = true;
    });
    expect(foundPDF).toBe(true);
  });

  it('preserves notecovePdf node when loading a note doc via loadFromYjs', () => {
    const state = createYjsStateWithPDFNode();
    const base64 = uint8ArrayToBase64(state);

    const result = NoteCoveEditor.loadFromYjs('note-id-note', base64, false, 'note');
    expect(result).toBe(true);

    let foundPDF = false;
    NoteCoveEditor.editor!.state.doc.descendants((node) => {
      if (node.type.name === 'notecovePdf') foundPDF = true;
    });
    expect(foundPDF).toBe(true);
  });

  it('does not replace content with blank paragraph when doc has content (guard fix)', () => {
    const state = createYjsStateWithPDFNode();
    const base64 = uint8ArrayToBase64(state);

    NoteCoveEditor.loadFromYjs('note-id-guard', base64, false, 'task');

    expect(NoteCoveEditor.editor!.isEmpty).toBe(false);
  });
});

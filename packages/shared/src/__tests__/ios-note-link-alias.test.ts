/**
 * @jest-environment jsdom
 *
 * Tests for iOS Editor [[N:id|title]] Note Link Alias Support
 *
 * Verifies that the iOS inter-note-link extension decorates [[N:id|title]] syntax
 * the same way it decorates the standard [[id|title]] wikilink format.
 */

import { findAndDecorateLinks } from '../ios-editor/extensions/inter-note-link';
import { Schema } from '@tiptap/pm/model';

// Minimal ProseMirror schema for testing
const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    text: { group: 'inline', inline: true },
  },
});

function createDoc(text: string) {
  return schema.node('doc', null, [schema.node('paragraph', null, [schema.text(text)])]);
}

/** Count the number of links decorated (each link produces 2 decorations: hide + widget) */
function countDecoratedLinks(decoSet: ReturnType<typeof findAndDecorateLinks>): number {
  return decoSet.find().length / 2;
}

const BASE32_ID = '7zjn42r72k7cgzy589m7jy7f7f';
const FULL_UUID = '550e8400-e29b-41d4-a716-446655440000';

describe('iOS Editor - [[N:id|title]] note link alias', () => {
  it('should create a decoration for [[N:id|title]] with Base32 ID', () => {
    const doc = createDoc(`text [[N:${BASE32_ID}|My Note]] here`);
    const decoSet = findAndDecorateLinks(doc);
    expect(countDecoratedLinks(decoSet)).toBe(1);
  });

  it('should create a decoration for [[N:id|title]] with full EntityId', () => {
    const doc = createDoc(`text [[N:${FULL_UUID}|My Note]] here`);
    const decoSet = findAndDecorateLinks(doc);
    expect(countDecoratedLinks(decoSet)).toBe(1);
  });

  it('should create a decoration for [[n:id|title]] (lowercase prefix)', () => {
    const doc = createDoc(`text [[n:${BASE32_ID}|My Note]] here`);
    const decoSet = findAndDecorateLinks(doc);
    expect(countDecoratedLinks(decoSet)).toBe(1);
  });

  it('should handle [[N:id|title]] and [[id|title]] links in the same document', () => {
    const doc = createDoc(`[[${FULL_UUID}|Standard Link]] and [[N:${BASE32_ID}|Note Link]]`);
    const decoSet = findAndDecorateLinks(doc);
    expect(countDecoratedLinks(decoSet)).toBe(2);
  });

  it('should NOT create a decoration for invalid [[N:id|title]] (bad ID length)', () => {
    const doc = createDoc('[[N:tooshort|My Note]]');
    const decoSet = findAndDecorateLinks(doc);
    expect(countDecoratedLinks(decoSet)).toBe(0);
  });
});

/**
 * Test that iOS hashtag extension does not decorate # inside wikilink brackets.
 *
 * The findHashtags() function should skip #patterns that appear inside [[...]]
 * wikilink syntax, since those are heading references, not hashtags.
 */

import { findHashtags } from '../ios-editor/extensions/hashtag';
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

function getDecorationTags(doc: ReturnType<typeof createDoc>): string[] {
  const decoSet = findHashtags(doc);
  const tags: string[] = [];
  const decos = decoSet.find();
  for (const deco of decos) {
    // Inline decorations store attrs on deco.type.attrs (ProseMirror internals)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const attrs = (deco as any).type?.attrs as Record<string, string> | undefined;
    if (attrs?.['data-tag']) {
      tags.push(attrs['data-tag']);
    }
  }
  return tags;
}

describe('iOS Hashtag + Wikilink interaction', () => {
  it('should NOT decorate # inside a wikilink with heading reference', () => {
    const doc = createDoc('[[abc123def456ghij7890klmn#h_section1|My Note]]');
    const tags = getDecorationTags(doc);
    expect(tags).toEqual([]);
  });

  it('should NOT decorate arbitrary heading text after # in wikilink', () => {
    const doc = createDoc('[[abc123def456ghij7890klmn#Architecture|Design Doc]]');
    const tags = getDecorationTags(doc);
    expect(tags).toEqual([]);
  });

  it('should decorate real hashtag but NOT # inside wikilink', () => {
    const doc = createDoc('#realtag [[abc123#h_section1|My Note]]');
    const tags = getDecorationTags(doc);
    expect(tags).toEqual(['realtag']);
  });

  it('should decorate hashtag after a wikilink', () => {
    const doc = createDoc('[[abc123|My Note]] #aftertag');
    const tags = getDecorationTags(doc);
    expect(tags).toEqual(['aftertag']);
  });

  it('should handle multiple wikilinks with heading refs', () => {
    const doc = createDoc('#tag1 [[noteA#h_heading1|Note A]] and [[noteB#Overview|Note B]] #tag2');
    const tags = getDecorationTags(doc);
    expect(tags).toEqual(['tag1', 'tag2']);
  });

  it('should NOT decorate # inside same-note heading link', () => {
    const doc = createDoc('[[#h_abcd1234|Section Title]]');
    const tags = getDecorationTags(doc);
    expect(tags).toEqual([]);
  });
});

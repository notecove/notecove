/**
 * Tests for the shared createHeadingIdPlugin() factory.
 *
 * This is the ProseMirror appendTransaction plugin, previously duplicated
 * byte-for-byte between desktop's CollapsibleHeading.ts and shared's
 * ios-collapsible-heading.ts, that auto-assigns stable heading ids
 * (h_XXXXXXXX format) whenever the document changes.
 */

import { Schema } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { createHeadingIdPlugin } from '../heading-id-plugin';
import { isValidHeadingId } from '../../utils/heading-extractor';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    heading: {
      group: 'block',
      content: 'inline*',
      attrs: { level: { default: 1 }, id: { default: null } },
    },
    text: { group: 'inline', inline: true },
  },
});

function createState() {
  return EditorState.create({
    schema,
    doc: schema.node('doc', null, [schema.node('paragraph')]),
    plugins: [createHeadingIdPlugin()],
  });
}

describe('createHeadingIdPlugin', () => {
  it('assigns a valid heading id when a heading without one is inserted', () => {
    let state = createState();
    const tr = state.tr.replaceWith(
      0,
      state.doc.content.size,
      schema.node('heading', { level: 1 }, [schema.text('Title')])
    );
    state = state.apply(tr);

    const heading = state.doc.firstChild;
    expect(heading?.attrs['id']).toBeTruthy();
    expect(isValidHeadingId(heading?.attrs['id'] as string)).toBe(true);
  });

  it('preserves an existing valid heading id', () => {
    let state = createState();
    const existingId = 'h_AbCd1234';
    const tr = state.tr.replaceWith(
      0,
      state.doc.content.size,
      schema.node('heading', { level: 1, id: existingId }, [schema.text('Title')])
    );
    state = state.apply(tr);

    expect(state.doc.firstChild?.attrs['id']).toBe(existingId);
  });

  it('replaces an invalid existing heading id', () => {
    let state = createState();
    const tr = state.tr.replaceWith(
      0,
      state.doc.content.size,
      schema.node('heading', { level: 1, id: 'not-valid' }, [schema.text('Title')])
    );
    state = state.apply(tr);

    const id = state.doc.firstChild?.attrs['id'] as string;
    expect(isValidHeadingId(id)).toBe(true);
    expect(id).not.toBe('not-valid');
  });

  it('assigns distinct ids to multiple headings inserted without ids', () => {
    let state = createState();
    const tr = state.tr.replaceWith(0, state.doc.content.size, [
      schema.node('heading', { level: 1 }, [schema.text('One')]),
      schema.node('heading', { level: 1 }, [schema.text('Two')]),
    ]);
    state = state.apply(tr);

    const ids: string[] = [];
    state.doc.descendants((node) => {
      if (node.type.name === 'heading') {
        ids.push(node.attrs['id'] as string);
      }
      return true;
    });

    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    ids.forEach((id) => expect(isValidHeadingId(id)).toBe(true));
  });

  it('does not modify the document when no transaction changed it', () => {
    let state = createState();
    const tr = state.tr; // no-op transaction, docChanged is false
    const result = state.apply(tr);
    expect(result.doc).toBe(state.doc);
  });
});

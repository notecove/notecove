import { BacklinkItemSchema, TaskInboundLinksResultSchema } from '../inbound-links.js';

function validNoteBacklink(): unknown {
  return {
    id: 'note-1',
    title: 'A note',
    sdId: 'sd-1',
    folderId: 'folder-1',
    created: 1000,
    modified: 2000,
    deleted: false,
    pinned: false,
    contentPreview: 'preview',
    contentText: 'full text',
  };
}

describe('BacklinkItemSchema', () => {
  it('parses a valid note backlink (no task field)', () => {
    expect(() => BacklinkItemSchema.parse(validNoteBacklink())).not.toThrow();
  });

  it('parses a valid task backlink (with task field)', () => {
    expect(() =>
      BacklinkItemSchema.parse({
        ...validNoteBacklink(),
        task: {
          projectSlugPrefix: 'WORK',
          slug: 'WORK-abc',
          stateName: 'Doing',
          stateColor: '#22C55E',
        },
      })
    ).not.toThrow();
  });

  it('parses with a null folderId', () => {
    expect(() =>
      BacklinkItemSchema.parse({ ...validNoteBacklink(), folderId: null })
    ).not.toThrow();
  });

  it('rejects a missing required field', () => {
    const { contentText: _c, ...rest } = validNoteBacklink() as Record<string, unknown>;
    expect(() => BacklinkItemSchema.parse(rest)).toThrow();
  });

  it('rejects an unrecognized top-level key', () => {
    expect(() => BacklinkItemSchema.parse({ ...validNoteBacklink(), extra: 1 })).toThrow();
  });

  it('rejects a task sub-object missing a required field', () => {
    expect(() =>
      BacklinkItemSchema.parse({
        ...validNoteBacklink(),
        task: { projectSlugPrefix: 'WORK', slug: 'WORK-abc', stateName: 'Doing' },
      })
    ).toThrow();
  });
});

describe('TaskInboundLinksResultSchema', () => {
  it('parses an empty backlinks list', () => {
    expect(() => TaskInboundLinksResultSchema.parse({ backlinks: [] })).not.toThrow();
  });

  it('parses a list with items', () => {
    expect(() =>
      TaskInboundLinksResultSchema.parse({ backlinks: [validNoteBacklink()] })
    ).not.toThrow();
  });
});

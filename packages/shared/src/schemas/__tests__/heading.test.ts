import { HeadingInfoSchema, NoteHeadingsResultSchema } from '../heading.js';

function valid(): unknown {
  return { id: 'h1', text: 'Introduction', level: 1 };
}

describe('HeadingInfoSchema', () => {
  it('parses a valid heading', () => {
    expect(() => HeadingInfoSchema.parse(valid())).not.toThrow();
  });

  it('rejects a missing required field', () => {
    const { level: _l, ...rest } = valid() as Record<string, unknown>;
    expect(() => HeadingInfoSchema.parse(rest)).toThrow();
  });

  it('rejects an unrecognized top-level key', () => {
    expect(() => HeadingInfoSchema.parse({ ...valid(), extra: 1 })).toThrow();
  });
});

describe('NoteHeadingsResultSchema', () => {
  it('parses an empty headings list', () => {
    expect(() => NoteHeadingsResultSchema.parse({ headings: [] })).not.toThrow();
  });

  it('parses a list with items', () => {
    expect(() => NoteHeadingsResultSchema.parse({ headings: [valid()] })).not.toThrow();
  });
});

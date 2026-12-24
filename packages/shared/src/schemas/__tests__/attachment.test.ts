import {
  AttachmentListItemSchema,
  AttachmentListResponseSchema,
  AttachmentAddResultSchema,
} from '../attachment.js';

function validListItem(): unknown {
  return {
    type: 'image',
    attachmentId: 'att-1',
    filename: 'photo.png',
    mimeType: 'image/png',
    anchored: true,
    markdownRef: '![photo.png](att-1)',
  };
}

describe('AttachmentListItemSchema', () => {
  it('parses a valid anchored (content-extracted) attachment', () => {
    expect(() => AttachmentListItemSchema.parse(validListItem())).not.toThrow();
  });

  it('parses a valid unanchored (disk-scanned) attachment', () => {
    expect(() =>
      AttachmentListItemSchema.parse({ ...validListItem(), anchored: false })
    ).not.toThrow();
  });

  it('parses with alt and caption present (image nodes)', () => {
    expect(() =>
      AttachmentListItemSchema.parse({ ...validListItem(), alt: 'A photo', caption: 'Figure 1' })
    ).not.toThrow();
  });

  it('parses without filename/mimeType (optional)', () => {
    const { filename: _f, mimeType: _m, ...rest } = validListItem() as Record<string, unknown>;
    expect(() => AttachmentListItemSchema.parse(rest)).not.toThrow();
  });

  it('rejects a missing anchored field (server always sets it)', () => {
    const { anchored: _a, ...rest } = validListItem() as Record<string, unknown>;
    expect(() => AttachmentListItemSchema.parse(rest)).toThrow();
  });

  it('rejects a missing markdownRef field (server always sets it)', () => {
    const { markdownRef: _m, ...rest } = validListItem() as Record<string, unknown>;
    expect(() => AttachmentListItemSchema.parse(rest)).toThrow();
  });

  it('rejects an invalid type value', () => {
    expect(() => AttachmentListItemSchema.parse({ ...validListItem(), type: 'audio' })).toThrow();
  });

  it('rejects an unrecognized top-level key', () => {
    expect(() => AttachmentListItemSchema.parse({ ...validListItem(), extra: 1 })).toThrow();
  });
});

describe('AttachmentListResponseSchema', () => {
  it('parses an empty attachments list', () => {
    expect(() => AttachmentListResponseSchema.parse({ attachments: [] })).not.toThrow();
  });

  it('parses a list with items', () => {
    expect(() =>
      AttachmentListResponseSchema.parse({ attachments: [validListItem()] })
    ).not.toThrow();
  });
});

describe('AttachmentAddResultSchema', () => {
  function validAddResult(): unknown {
    return {
      attachmentId: 'att-1',
      filename: 'report.pdf',
      mimeType: 'application/pdf',
      size: 12345,
      sdId: 'sd-abc',
      markdownRef: '![report.pdf](att-1)',
    };
  }

  it('parses a valid attachment-add result', () => {
    expect(() => AttachmentAddResultSchema.parse(validAddResult())).not.toThrow();
  });

  it('rejects a missing required field', () => {
    const { sdId: _sdId, ...rest } = validAddResult() as Record<string, unknown>;
    expect(() => AttachmentAddResultSchema.parse(rest)).toThrow();
  });

  it('rejects an unrecognized top-level key', () => {
    expect(() => AttachmentAddResultSchema.parse({ ...validAddResult(), extra: 1 })).toThrow();
  });
});

import {
  CommentThreadSchema,
  CommentThreadListResponseSchema,
  CommentAddResultSchema,
  CommentReplyResultSchema,
} from '../comment-thread.js';

function validReply(): unknown {
  return {
    id: 'reply-1',
    threadId: 'thread-1',
    authorId: 'user-1',
    authorName: 'Ada Lovelace',
    authorHandle: 'ada',
    content: 'A reply',
    created: 1700000000000,
    modified: 1700000000000,
  };
}

function validThread(): unknown {
  return {
    id: 'thread-1',
    noteId: 'note-1',
    originalText: 'the selected text',
    authorId: 'user-1',
    authorName: 'Ada Lovelace',
    authorHandle: 'ada',
    content: 'A comment',
    created: 1700000000000,
    modified: 1700000000000,
    resolved: false,
    resolvedBy: null,
    resolvedAt: null,
    replies: [validReply()],
  };
}

describe('CommentThreadSchema', () => {
  it('parses a realistic fixture without contentJson present', () => {
    expect(() => CommentThreadSchema.parse(validThread())).not.toThrow();
  });

  it('parses a fixture with contentJson present on thread and reply (--fields contentJson)', () => {
    const data = validThread() as Record<string, unknown>;
    data.contentJson = '{"type":"doc"}';
    (data.replies as Record<string, unknown>[])[0].contentJson = null;
    expect(() => CommentThreadSchema.parse(data)).not.toThrow();
  });

  it('rejects an object missing a required field', () => {
    const data = validThread() as Record<string, unknown>;
    delete data.resolved;
    expect(() => CommentThreadSchema.parse(data)).toThrow();
  });

  it('rejects an object with an extra undeclared key (strict-mode leak detection)', () => {
    const data = validThread() as Record<string, unknown>;
    data.anchorStart = new Uint8Array([1, 2, 3]);
    expect(() => CommentThreadSchema.parse(data)).toThrow();
  });

  it('rejects a reply with an extra undeclared key (strict-mode leak detection)', () => {
    const data = validThread() as Record<string, unknown>;
    (data.replies as Record<string, unknown>[])[0].anchorStart = 'leak';
    expect(() => CommentThreadSchema.parse(data)).toThrow();
  });
});

describe('CommentThreadListResponseSchema', () => {
  it('parses an array of threads', () => {
    expect(() => CommentThreadListResponseSchema.parse([validThread()])).not.toThrow();
  });
});

describe('CommentAddResultSchema', () => {
  it('parses the comments-add response shape', () => {
    const data = { success: true, threadId: 'thread-1', thread: validThread() };
    expect(() => CommentAddResultSchema.parse(data)).not.toThrow();
  });
});

describe('CommentReplyResultSchema', () => {
  it('parses the comments-reply response shape', () => {
    expect(() =>
      CommentReplyResultSchema.parse({ success: true, replyId: 'reply-1' })
    ).not.toThrow();
  });
});

import {
  MessageSchema,
  MessageListResponseSchema,
  MessagePostResultSchema,
  MessageListWithCursorResponseSchema,
  MessageMutationResultSchema,
  ReplySchema,
  ReplyResultSchema,
  ReactionSchema,
  ReactionResultSchema,
} from '../chat-message.js';

function validReaction(targetType: 'message' | 'reply' = 'message'): unknown {
  return {
    id: 'reaction-1',
    targetType,
    targetId: 'message-1',
    emoji: '👍',
    authorId: 'user-1',
    authorName: 'Ada Lovelace',
    created: 1700000000000,
  };
}

function validReply(): unknown {
  return {
    id: 'reply-1',
    messageId: 'message-1',
    authorId: 'user-1',
    authorName: 'Ada Lovelace',
    authorHandle: 'ada',
    content: 'A reply',
    created: 1700000000000,
    modified: 1700000000000,
  };
}

function validMessage(): unknown {
  return {
    id: 'message-1',
    channelId: 'chan-1',
    authorId: 'user-1',
    authorName: 'Ada Lovelace',
    authorHandle: 'ada',
    content: 'Hello world',
    created: 1700000000000,
    modified: 1700000000000,
    deleted: false,
    delivered: true,
    pending: [],
    replies: [validReply()],
    reactions: [validReaction()],
  };
}

describe('ReactionSchema', () => {
  it('parses a message-targeted reaction', () => {
    expect(() => ReactionSchema.parse(validReaction('message'))).not.toThrow();
  });

  it('parses a reply-targeted reaction', () => {
    expect(() => ReactionSchema.parse(validReaction('reply'))).not.toThrow();
  });

  it('rejects an invalid targetType', () => {
    const data = validReaction() as Record<string, unknown>;
    data.targetType = 'channel';
    expect(() => ReactionSchema.parse(data)).toThrow();
  });

  it('rejects an object with an extra undeclared key', () => {
    const data = validReaction() as Record<string, unknown>;
    data.extra = 'leak';
    expect(() => ReactionSchema.parse(data)).toThrow();
  });
});

describe('ReplySchema', () => {
  it('parses a realistic fixture without contentJson present', () => {
    expect(() => ReplySchema.parse(validReply())).not.toThrow();
  });

  it('parses a fixture with contentJson present', () => {
    const data = validReply() as Record<string, unknown>;
    data.contentJson = '{"type":"doc"}';
    expect(() => ReplySchema.parse(data)).not.toThrow();
  });

  it('rejects an object missing a required field', () => {
    const data = validReply() as Record<string, unknown>;
    delete data.content;
    expect(() => ReplySchema.parse(data)).toThrow();
  });

  it('rejects an object with an extra undeclared key', () => {
    const data = validReply() as Record<string, unknown>;
    data.anchorStart = 'leak';
    expect(() => ReplySchema.parse(data)).toThrow();
  });
});

describe('MessageSchema', () => {
  it('parses a realistic fixture without contentJson, editedAt, or deletedAt present', () => {
    expect(() => MessageSchema.parse(validMessage())).not.toThrow();
  });

  it('parses a fixture with contentJson, editedAt, deletedAt all present', () => {
    const data = validMessage() as Record<string, unknown>;
    data.contentJson = '{"type":"doc"}';
    data.editedAt = 1700000001000;
    data.deleted = true;
    data.deletedAt = 1700000002000;
    expect(() => MessageSchema.parse(data)).not.toThrow();
  });

  it('rejects an object missing a required field', () => {
    const data = validMessage() as Record<string, unknown>;
    delete data.delivered;
    expect(() => MessageSchema.parse(data)).toThrow();
  });

  it('rejects an object with an extra undeclared key (strict-mode leak detection)', () => {
    const data = validMessage() as Record<string, unknown>;
    data.anchorStart = 'leak';
    expect(() => MessageSchema.parse(data)).toThrow();
  });

  it('rejects a reply with an extra undeclared key nested inside a message', () => {
    const data = validMessage() as Record<string, unknown>;
    (data.replies as Record<string, unknown>[])[0].leak = true;
    expect(() => MessageSchema.parse(data)).toThrow();
  });
});

describe('MessageListResponseSchema', () => {
  it('parses an array of messages', () => {
    expect(() => MessageListResponseSchema.parse([validMessage()])).not.toThrow();
  });
});

describe('MessagePostResultSchema', () => {
  it('parses a successful post result', () => {
    const data = { success: true, messageId: 'message-1', message: validMessage() };
    expect(() => MessagePostResultSchema.parse(data)).not.toThrow();
  });

  it('parses a result with a null message', () => {
    const data = { success: true, messageId: 'message-1', message: null };
    expect(() => MessagePostResultSchema.parse(data)).not.toThrow();
  });

  it('rejects an object with an extra undeclared key', () => {
    const data = { success: true, messageId: 'message-1', message: null, extra: 'leak' };
    expect(() => MessagePostResultSchema.parse(data)).toThrow();
  });
});

describe('MessageListWithCursorResponseSchema', () => {
  it('parses a page of messages with a cursor', () => {
    const data = { messages: [validMessage()], nextCursor: '1700000000000:message-1' };
    expect(() => MessageListWithCursorResponseSchema.parse(data)).not.toThrow();
  });

  it('parses a final page with a null cursor', () => {
    const data = { messages: [validMessage()], nextCursor: null };
    expect(() => MessageListWithCursorResponseSchema.parse(data)).not.toThrow();
  });
});

describe('MessageMutationResultSchema', () => {
  it('parses a successful edit/delete result', () => {
    const data = { success: true, message: validMessage() };
    expect(() => MessageMutationResultSchema.parse(data)).not.toThrow();
  });

  it('parses a result with a null message', () => {
    const data = { success: true, message: null };
    expect(() => MessageMutationResultSchema.parse(data)).not.toThrow();
  });

  it('rejects an object with an extra undeclared key', () => {
    const data = { success: true, message: null, extra: 'leak' };
    expect(() => MessageMutationResultSchema.parse(data)).toThrow();
  });
});

describe('ReplyResultSchema', () => {
  it('parses a successful reply result', () => {
    const data = { success: true, replyId: 'reply-1', reply: validReply() };
    expect(() => ReplyResultSchema.parse(data)).not.toThrow();
  });

  it('parses a result with a null reply', () => {
    const data = { success: true, replyId: 'reply-1', reply: null };
    expect(() => ReplyResultSchema.parse(data)).not.toThrow();
  });
});

describe('ReactionResultSchema', () => {
  it('parses a successful reaction result', () => {
    const data = { success: true, reactionId: 'reaction-1', reaction: validReaction() };
    expect(() => ReactionResultSchema.parse(data)).not.toThrow();
  });

  it('parses a result with a null reaction', () => {
    const data = { success: true, reactionId: 'reaction-1', reaction: null };
    expect(() => ReactionResultSchema.parse(data)).not.toThrow();
  });
});

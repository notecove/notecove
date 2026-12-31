import {
  ChannelSchema,
  ChannelListResponseSchema,
  ChannelCreateResultSchema,
  ChannelMutationResultSchema,
  ChannelPurgeResultSchema,
  EmbeddedLinkSchema,
} from '../chat-channel.js';

function validChannel(): unknown {
  return {
    id: 'chan-1',
    sdId: 'sd-1',
    name: 'general',
    participants: ['user-1', 'user-2'],
    pinnedLinkId: null,
    description: null,
    deleted: false,
    created: 1700000000000,
    modified: 1700000000000,
  };
}

describe('ChannelSchema', () => {
  it('parses a realistic fixture', () => {
    expect(() => ChannelSchema.parse(validChannel())).not.toThrow();
  });

  it('parses a fixture matching the real server response shape (regression: toChannelResponse always includes description)', () => {
    // Mirrors toChannelResponse's output shape (chat-message-helpers.ts) exactly,
    // which every real channel show/list/create/delete/restore response goes through.
    const data = {
      id: 'chan-1',
      sdId: 'sd-1',
      name: 'general',
      participants: ['user-1', 'user-2'],
      pinnedLinkId: null,
      description: 'A channel for general discussion',
      deleted: false,
      created: 1700000000000,
      modified: 1700000000000,
    };
    expect(() => ChannelSchema.parse(data)).not.toThrow();
  });

  it('parses a fixture with a pinnedLinkId set', () => {
    const data = validChannel() as Record<string, unknown>;
    data.pinnedLinkId = 'link-1';
    expect(() => ChannelSchema.parse(data)).not.toThrow();
  });

  it('rejects an object missing a required field', () => {
    const data = validChannel() as Record<string, unknown>;
    delete data.name;
    expect(() => ChannelSchema.parse(data)).toThrow();
  });

  it('rejects an object with the wrong type for a field', () => {
    const data = validChannel() as Record<string, unknown>;
    data.participants = 'not-an-array';
    expect(() => ChannelSchema.parse(data)).toThrow();
  });

  it('rejects an object with an extra undeclared key (strict-mode leak detection)', () => {
    const data = validChannel() as Record<string, unknown>;
    data.purged = false;
    expect(() => ChannelSchema.parse(data)).toThrow();
  });
});

describe('ChannelListResponseSchema', () => {
  it('parses an array of channels', () => {
    expect(() => ChannelListResponseSchema.parse([validChannel()])).not.toThrow();
  });
});

describe('ChannelCreateResultSchema', () => {
  it('parses a successful create result', () => {
    const data = {
      success: true,
      channelId: 'chan-1',
      channel: validChannel(),
    };
    expect(() => ChannelCreateResultSchema.parse(data)).not.toThrow();
  });

  it('rejects an object with an extra undeclared key', () => {
    const data = {
      success: true,
      channelId: 'chan-1',
      channel: validChannel(),
      extra: 'leak',
    };
    expect(() => ChannelCreateResultSchema.parse(data)).toThrow();
  });
});

describe('ChannelMutationResultSchema', () => {
  it('parses a successful delete/restore result', () => {
    const data = { success: true, channel: validChannel() };
    expect(() => ChannelMutationResultSchema.parse(data)).not.toThrow();
  });

  it('rejects an object with an extra undeclared key', () => {
    const data = { success: true, channel: validChannel(), extra: 'leak' };
    expect(() => ChannelMutationResultSchema.parse(data)).toThrow();
  });
});

describe('ChannelPurgeResultSchema', () => {
  it('parses a successful purge result', () => {
    expect(() => ChannelPurgeResultSchema.parse({ success: true })).not.toThrow();
  });

  it('rejects an object with an extra undeclared key', () => {
    expect(() => ChannelPurgeResultSchema.parse({ success: true, channel: {} })).toThrow();
  });
});

describe('EmbeddedLinkSchema', () => {
  function validLink(): unknown {
    return {
      linkType: 'task',
      itemId: 'task-1',
      vectorClockAtSend: { 'instance-1': 3, 'instance-2': 5 },
    };
  }

  it('parses a realistic fixture for each linkType', () => {
    for (const linkType of ['task', 'note', 'folder']) {
      const data = validLink() as Record<string, unknown>;
      data.linkType = linkType;
      expect(() => EmbeddedLinkSchema.parse(data)).not.toThrow();
    }
  });

  it('rejects an invalid linkType', () => {
    const data = validLink() as Record<string, unknown>;
    data.linkType = 'project';
    expect(() => EmbeddedLinkSchema.parse(data)).toThrow();
  });

  it('rejects a non-numeric vector clock value', () => {
    const data = validLink() as Record<string, unknown>;
    data.vectorClockAtSend = { 'instance-1': 'not-a-number' };
    expect(() => EmbeddedLinkSchema.parse(data)).toThrow();
  });

  it('rejects an object with an extra undeclared key (strict-mode leak detection)', () => {
    const data = validLink() as Record<string, unknown>;
    data.extra = 'leak';
    expect(() => EmbeddedLinkSchema.parse(data)).toThrow();
  });
});

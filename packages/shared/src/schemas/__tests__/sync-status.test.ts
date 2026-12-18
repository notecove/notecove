import { SyncStatusSchema } from '../sync-status.js';

function valid(): unknown {
  return {
    trustedPeers: [
      {
        instanceId: 'inst-1',
        deviceName: "Riley's Laptop",
        approvedAt: 1700000000000,
        sharedSdKeys: ['sd-1', 'sd-2'],
      },
    ],
    pendingUpdates: {
      total: 2,
      byItem: [
        {
          itemId: 'note-1',
          itemType: 'note',
          count: 2,
          latestReceivedAt: 1700000001000,
          senderInstanceIds: ['inst-2'],
        },
      ],
    },
  };
}

describe('SyncStatusSchema', () => {
  it('parses a valid sync status', () => {
    expect(() => SyncStatusSchema.parse(valid())).not.toThrow();
  });

  it('parses with no trusted peers and no pending updates', () => {
    expect(() =>
      SyncStatusSchema.parse({ trustedPeers: [], pendingUpdates: { total: 0, byItem: [] } })
    ).not.toThrow();
  });

  it('rejects a missing required field', () => {
    const v = valid() as Record<string, unknown>;
    const { pendingUpdates: _p, ...rest } = v;
    expect(() => SyncStatusSchema.parse(rest)).toThrow();
  });

  it('rejects an unrecognized top-level key', () => {
    expect(() => SyncStatusSchema.parse({ ...valid(), extra: 1 })).toThrow();
  });
});

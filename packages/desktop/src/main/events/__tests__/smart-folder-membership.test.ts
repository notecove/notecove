/**
 * @jest-environment node
 *
 * Unit tests for smart folder membership delta computation.
 *
 * Tests:
 * - getSmartFolderMembership: returns map of SF ID → cache for SFs containing the item
 * - emitSmartFolderMembershipDelta: emits matched/unmatched events for set differences
 */

import type { SmartFolderCache } from '../../database/smart-folder-repository';
import type { HandlerContext } from '../../ipc/handlers/types';
import {
  getSmartFolderMembership,
  emitSmartFolderMembershipDelta,
} from '../smart-folder-membership';

// Mock buildSmartFolderQuery — encode sfId in the SQL so tests can distinguish SFs
jest.mock('@notecove/shared', () => ({
  buildSmartFolderQuery: jest.fn().mockImplementation((sfId: string) => ({
    sql: `SELECT id FROM items WHERE sf_id = '${sfId}'`,
    params: [],
  })),
}));

function makeSmartFolder(id: string, name: string, sdId = 'sd-1'): SmartFolderCache {
  return {
    id,
    sdId,
    name,
    icon: 'filter',
    filterJson: '{}',
    sortJson: '{}',
    created: 1000,
    modified: 1000,
    deleted: false,
    order: 0,
  };
}

function buildMockDb(options: {
  smartFolders: SmartFolderCache[];
  membershipMap: Map<string, boolean>; // sfId → is item in SF
}) {
  const { smartFolders, membershipMap } = options;
  const sfRepo = {
    getSmartFoldersBySd: jest.fn().mockResolvedValue(smartFolders),
    // sql encodes sfId as "...WHERE sf_id = '{sfId}'" via the mock above
    isItemInResults: jest.fn().mockImplementation((sql: string) => {
      const match = /sf_id = '([^']+)'/.exec(sql);
      const sfId = match?.[1] ?? '';
      return Promise.resolve(membershipMap.get(sfId) ?? false);
    }),
  };
  return {
    getSmartFolderRepository: jest.fn().mockReturnValue(sfRepo),
    sfRepo,
  };
}

function buildMockCtx(emitMock: jest.Mock): HandlerContext {
  return {
    eventBus: { emit: emitMock },
    database: {},
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;
}

describe('getSmartFolderMembership', () => {
  it('returns empty map when no smart folders exist', async () => {
    const db = buildMockDb({ smartFolders: [], membershipMap: new Map() });
    const result = await getSmartFolderMembership(db as never, 'item-1', 'sd-1');
    expect(result.size).toBe(0);
  });

  it('returns map of SFs that contain the item', async () => {
    const sf1 = makeSmartFolder('sf-1', 'All Tasks');
    const sf2 = makeSmartFolder('sf-2', 'High Priority');
    const sf3 = makeSmartFolder('sf-3', 'Completed');
    const db = buildMockDb({
      smartFolders: [sf1, sf2, sf3],
      membershipMap: new Map([
        ['sf-1', true],
        ['sf-2', true],
        ['sf-3', false],
      ]),
    });

    const result = await getSmartFolderMembership(db as never, 'task-1', 'sd-1');
    expect(result.size).toBe(2);
    expect(result.has('sf-1')).toBe(true);
    expect(result.has('sf-2')).toBe(true);
    expect(result.has('sf-3')).toBe(false);
  });

  it('includes the SmartFolderCache in the map values', async () => {
    const sf1 = makeSmartFolder('sf-1', 'My SF');
    const db = buildMockDb({
      smartFolders: [sf1],
      membershipMap: new Map([['sf-1', true]]),
    });

    const result = await getSmartFolderMembership(db as never, 'task-1', 'sd-1');
    expect(result.get('sf-1')).toEqual(sf1);
  });

  it('calls getSmartFoldersBySd with the provided sdId', async () => {
    const db = buildMockDb({ smartFolders: [], membershipMap: new Map() });
    await getSmartFolderMembership(db as never, 'item-1', 'sd-custom');
    expect(db.sfRepo.getSmartFoldersBySd).toHaveBeenCalledWith('sd-custom');
  });
});

describe('emitSmartFolderMembershipDelta', () => {
  it('emits item_matched for SFs in nextMembership but not prevMembership', () => {
    const emitMock = jest.fn();
    const ctx = buildMockCtx(emitMock);

    const sf1 = makeSmartFolder('sf-1', 'All Tasks');
    const prev = new Map<string, SmartFolderCache>();
    const next = new Map<string, SmartFolderCache>([['sf-1', sf1]]);

    emitSmartFolderMembershipDelta(ctx, 'task-1', 'task', 'sd-1', prev, next);

    expect(emitMock).toHaveBeenCalledTimes(1);
    const emitted = emitMock.mock.calls[0][0];
    expect(emitted.type).toBe('smart_folder.item_matched');
    expect(emitted.item.type).toBe('smart_folder');
    expect(emitted.item.id).toBe('sf-1');
    expect(emitted.payload.smart_folder.id).toBe('sf-1');
    expect(emitted.payload.smart_folder.name).toBe('All Tasks');
    expect(emitted.payload.item.type).toBe('task');
    expect(emitted.payload.item.id).toBe('task-1');
  });

  it('emits item_unmatched for SFs in prevMembership but not nextMembership', () => {
    const emitMock = jest.fn();
    const ctx = buildMockCtx(emitMock);

    const sf1 = makeSmartFolder('sf-1', 'Completed');
    const prev = new Map<string, SmartFolderCache>([['sf-1', sf1]]);
    const next = new Map<string, SmartFolderCache>();

    emitSmartFolderMembershipDelta(ctx, 'task-1', 'task', 'sd-1', prev, next);

    expect(emitMock).toHaveBeenCalledTimes(1);
    const emitted = emitMock.mock.calls[0][0];
    expect(emitted.type).toBe('smart_folder.item_unmatched');
    expect(emitted.payload.smart_folder.id).toBe('sf-1');
    expect(emitted.payload.item.id).toBe('task-1');
  });

  it('emits both matched and unmatched when memberships differ', () => {
    const emitMock = jest.fn();
    const ctx = buildMockCtx(emitMock);

    const sf1 = makeSmartFolder('sf-1', 'Old SF');
    const sf2 = makeSmartFolder('sf-2', 'New SF');
    const sf3 = makeSmartFolder('sf-3', 'Unchanged SF');
    const prev = new Map<string, SmartFolderCache>([
      ['sf-1', sf1],
      ['sf-3', sf3],
    ]);
    const next = new Map<string, SmartFolderCache>([
      ['sf-2', sf2],
      ['sf-3', sf3],
    ]);

    emitSmartFolderMembershipDelta(ctx, 'task-1', 'task', 'sd-1', prev, next);

    expect(emitMock).toHaveBeenCalledTimes(2);
    const types = emitMock.mock.calls.map((args: [{ type: string }]) => args[0].type);
    expect(types).toContain('smart_folder.item_matched');
    expect(types).toContain('smart_folder.item_unmatched');

    const matched = emitMock.mock.calls.find(
      (args: [{ type: string }]) => args[0].type === 'smart_folder.item_matched'
    )![0];
    expect(matched.payload.smart_folder.id).toBe('sf-2');

    const unmatched = emitMock.mock.calls.find(
      (args: [{ type: string }]) => args[0].type === 'smart_folder.item_unmatched'
    )![0];
    expect(unmatched.payload.smart_folder.id).toBe('sf-1');
  });

  it('does not emit anything when memberships are unchanged', () => {
    const emitMock = jest.fn();
    const ctx = buildMockCtx(emitMock);

    const sf1 = makeSmartFolder('sf-1', 'Unchanged');
    const membership = new Map<string, SmartFolderCache>([['sf-1', sf1]]);

    emitSmartFolderMembershipDelta(ctx, 'task-1', 'task', 'sd-1', membership, membership);

    expect(emitMock).not.toHaveBeenCalled();
  });

  it('does not emit when no eventBus on context', () => {
    const ctx = {
      eventBus: undefined,
      database: {},
      logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
      profileId: 'profile-1',
    } as unknown as HandlerContext;

    const sf1 = makeSmartFolder('sf-1', 'New SF');
    const prev = new Map<string, SmartFolderCache>();
    const next = new Map<string, SmartFolderCache>([['sf-1', sf1]]);

    // Should not throw
    expect(() => {
      emitSmartFolderMembershipDelta(ctx, 'task-1', 'task', 'sd-1', prev, next);
    }).not.toThrow();
  });

  it('includes source=local and timestamp in emitted events', () => {
    const emitMock = jest.fn();
    const ctx = buildMockCtx(emitMock);

    const sf1 = makeSmartFolder('sf-1', 'SF');
    const prev = new Map<string, SmartFolderCache>();
    const next = new Map<string, SmartFolderCache>([['sf-1', sf1]]);

    emitSmartFolderMembershipDelta(ctx, 'task-1', 'task', 'sd-1', prev, next);

    const emitted = emitMock.mock.calls[0][0];
    expect(emitted.source).toBe('local');
    expect(emitted.timestamp).toBeDefined();
    expect(emitted.id).toBeDefined();
  });
});

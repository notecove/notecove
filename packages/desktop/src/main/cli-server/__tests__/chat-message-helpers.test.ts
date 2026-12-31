import { resolveEmbeddedLinks, resolvePendingLinkTitle } from '../chat-message-helpers';
import type { ScannedLink } from '@notecove/shared/chat';
import type { HandlerContext } from '../../ipc/handlers/types';

function makeDatabase(overrides: Record<string, unknown> = {}) {
  return {
    getTaskRepository: jest.fn().mockReturnValue({ getTask: jest.fn().mockResolvedValue(null) }),
    getNoteRepository: jest.fn().mockReturnValue({ getNote: jest.fn().mockResolvedValue(null) }),
    getFolderSyncState: jest.fn().mockResolvedValue(null),
    ...overrides,
  } as unknown as HandlerContext['database'];
}

function makeCrdtManager(overrides: Record<string, unknown> = {}) {
  return {
    loadNote: jest.fn().mockResolvedValue(undefined),
    unloadNote: jest.fn().mockResolvedValue(undefined),
    getVectorClock: jest.fn().mockReturnValue(undefined),
    ...overrides,
  } as unknown as HandlerContext['crdtManager'];
}

// resolveEmbeddedLinks previously awaited each scanned link's load -> getVectorClock
// -> unload cycle one at a time in a for-loop (gh#131 code review Finding -
// Performance): a message with several embedded links replayed each link's CRDT
// log tail sequentially instead of overlapping the disk I/O.
describe('resolveEmbeddedLinks (gh#131 code review Finding - Performance)', () => {
  it('resolves multiple note/task links concurrently rather than one at a time', async () => {
    let resolveNote1Load!: () => void;
    const note1LoadPromise = new Promise<void>((resolve) => {
      resolveNote1Load = resolve;
    });

    const loadNote = jest.fn((itemId: string) =>
      itemId === 'note-1' ? note1LoadPromise : Promise.resolve(undefined)
    );
    const crdtManager = makeCrdtManager({
      loadNote,
      getVectorClock: jest.fn().mockReturnValue({ counters: {}, exceptions: {} }),
    });
    const database = makeDatabase({
      getNoteRepository: jest.fn().mockReturnValue({
        getNote: jest.fn((id: string) => Promise.resolve({ id, sdId: 'sd-1' })),
      }),
    });

    const links: ScannedLink[] = [
      { itemType: 'note', itemId: 'note-1', label: 'Note 1' },
      { itemType: 'note', itemId: 'note-2', label: 'Note 2' },
    ];

    const resultPromise = resolveEmbeddedLinks(database, crdtManager, 'sd-1', links);

    // Flush microtasks without resolving note-1's load - if the links were
    // still resolved sequentially, note-2's loadNote would never be called
    // until note-1's entire load/unload cycle finished.
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }
    expect(loadNote).toHaveBeenCalledWith('note-2', 'sd-1', false);

    resolveNote1Load();
    const result = await resultPromise;

    expect(result.map((r) => r.itemId)).toEqual(['note-1', 'note-2']);
  });

  it('fetches folder sync state once even with multiple folder links to the same channel', async () => {
    const getFolderSyncState = jest.fn().mockResolvedValue({ vectorClock: '{}' });
    const database = makeDatabase({ getFolderSyncState });
    const crdtManager = makeCrdtManager();

    const links: ScannedLink[] = [
      { itemType: 'folder', itemId: 'folder-1', label: 'Folder 1' },
      { itemType: 'folder', itemId: 'folder-2', label: 'Folder 2' },
    ];

    const result = await resolveEmbeddedLinks(database, crdtManager, 'sd-1', links);

    expect(getFolderSyncState).toHaveBeenCalledTimes(1);
    expect(result.map((r) => r.itemId)).toEqual(['folder-1', 'folder-2']);
  });

  it('preserves scanned-link order in the result for a mix of link types', async () => {
    const database = makeDatabase({
      getFolderSyncState: jest.fn().mockResolvedValue({ vectorClock: '{}' }),
      getNoteRepository: jest.fn().mockReturnValue({
        getNote: jest.fn((id: string) =>
          Promise.resolve(id === 'note-1' ? { id, sdId: 'sd-1' } : null)
        ),
      }),
      getTaskRepository: jest.fn().mockReturnValue({
        getTask: jest.fn((id: string) =>
          Promise.resolve(id === 'task-1' ? { id, sdId: 'sd-1' } : null)
        ),
      }),
    });
    const crdtManager = makeCrdtManager({
      getVectorClock: jest.fn().mockReturnValue({ counters: {}, exceptions: {} }),
    });

    const links: ScannedLink[] = [
      { itemType: 'note', itemId: 'note-1', label: 'Note 1' },
      { itemType: 'folder', itemId: 'folder-1', label: 'Folder 1' },
      { itemType: 'task', itemId: 'task-1', label: 'Task 1' },
    ];

    const result = await resolveEmbeddedLinks(database, crdtManager, 'sd-1', links);

    expect(result.map((r) => ({ itemType: r.itemType, itemId: r.itemId }))).toEqual([
      { itemType: 'note', itemId: 'note-1' },
      { itemType: 'folder', itemId: 'folder-1' },
      { itemType: 'task', itemId: 'task-1' },
    ]);
  });

  it('skips a note/task link whose item no longer exists', async () => {
    const database = makeDatabase();
    const crdtManager = makeCrdtManager();

    const links: ScannedLink[] = [{ itemType: 'note', itemId: 'gone', label: 'Gone' }];
    const result = await resolveEmbeddedLinks(database, crdtManager, 'sd-1', links);

    expect(result).toEqual([]);
    expect(crdtManager.loadNote).not.toHaveBeenCalled();
  });

  it('skips a folder link when there is no cached folder sync state', async () => {
    const database = makeDatabase({ getFolderSyncState: jest.fn().mockResolvedValue(null) });
    const crdtManager = makeCrdtManager();

    const links: ScannedLink[] = [{ itemType: 'folder', itemId: 'folder-1', label: 'Folder 1' }];
    const result = await resolveEmbeddedLinks(database, crdtManager, 'sd-1', links);

    expect(result).toEqual([]);
  });

  it('skips a note link when the CRDT doc has no vector clock yet, and always unloads it', async () => {
    const database = makeDatabase({
      getNoteRepository: jest.fn().mockReturnValue({
        getNote: jest.fn((id: string) => Promise.resolve({ id, sdId: 'sd-1' })),
      }),
    });
    const crdtManager = makeCrdtManager({ getVectorClock: jest.fn().mockReturnValue(undefined) });

    const links: ScannedLink[] = [{ itemType: 'note', itemId: 'note-1', label: 'Note 1' }];
    const result = await resolveEmbeddedLinks(database, crdtManager, 'sd-1', links);

    expect(result).toEqual([]);
    expect(crdtManager.unloadNote).toHaveBeenCalledWith('note-1');
  });

  it('unloads the note even when getVectorClock throws', async () => {
    const database = makeDatabase({
      getNoteRepository: jest.fn().mockReturnValue({
        getNote: jest.fn((id: string) => Promise.resolve({ id, sdId: 'sd-1' })),
      }),
    });
    const crdtManager = makeCrdtManager({
      getVectorClock: jest.fn().mockImplementation(() => {
        throw new Error('boom');
      }),
    });

    const links: ScannedLink[] = [{ itemType: 'note', itemId: 'note-1', label: 'Note 1' }];

    await expect(resolveEmbeddedLinks(database, crdtManager, 'sd-1', links)).rejects.toThrow(
      'boom'
    );
    expect(crdtManager.unloadNote).toHaveBeenCalledWith('note-1');
  });
});

// resolvePendingLinkTitle previously looked up a pending link's title by
// itemId alone, with no check that the resolved row's sdId matched the
// channel's own sdId. A label-less embedded link (legacy messages, or a
// link whose itemId happens to collide with an item in another SD this
// profile also has synced) could leak that other SD's item title (IDOR).
describe('resolvePendingLinkTitle (gh#131 code review Finding - Security: cross-SD IDOR)', () => {
  it('returns the title when the resolved note belongs to the channel SD', async () => {
    const database = makeDatabase({
      getNoteRepository: jest.fn().mockReturnValue({
        getNote: jest.fn().mockResolvedValue({ id: 'note-1', sdId: 'sd-1', title: 'My Note' }),
      }),
    });

    const title = await resolvePendingLinkTitle(database, 'sd-1', {
      itemType: 'note',
      itemId: 'note-1',
      label: null,
    });

    expect(title).toBe('My Note');
  });

  it('returns null instead of leaking a note title from a different SD', async () => {
    const database = makeDatabase({
      getNoteRepository: jest.fn().mockReturnValue({
        // The note resolves by itemId alone, but it actually belongs to sd-2,
        // not the channel's sd-1.
        getNote: jest.fn().mockResolvedValue({ id: 'note-1', sdId: 'sd-2', title: 'Secret' }),
      }),
    });

    const title = await resolvePendingLinkTitle(database, 'sd-1', {
      itemType: 'note',
      itemId: 'note-1',
      label: null,
    });

    expect(title).toBeNull();
  });

  it('returns null instead of leaking a task title from a different SD', async () => {
    const database = makeDatabase({
      getTaskRepository: jest.fn().mockReturnValue({
        getTask: jest.fn().mockResolvedValue({ id: 'task-1', sdId: 'sd-2', title: 'Secret' }),
      }),
    });

    const title = await resolvePendingLinkTitle(database, 'sd-1', {
      itemType: 'task',
      itemId: 'task-1',
      label: null,
    });

    expect(title).toBeNull();
  });

  it('returns null instead of leaking a folder name from a different SD', async () => {
    const database = makeDatabase({
      getFolder: jest.fn().mockResolvedValue({ id: 'folder-1', sdId: 'sd-2', name: 'Secret' }),
    });

    const title = await resolvePendingLinkTitle(database, 'sd-1', {
      itemType: 'folder',
      itemId: 'folder-1',
      label: null,
    });

    expect(title).toBeNull();
  });

  it('prefers the send-time label over a live lookup', async () => {
    const database = makeDatabase();

    const title = await resolvePendingLinkTitle(database, 'sd-1', {
      itemType: 'note',
      itemId: 'note-1',
      label: 'Embedded Label',
    });

    expect(title).toBe('Embedded Label');
  });
});

/**
 * Stale-doc guard for task:update (gh#92; gh#131 code review Finding -
 * Concurrency, applied project-wide). handleUpdateTask calls
 * noteDoc.updateMetadata(), which overwrites existing metadata fields
 * (title, stateId, priority, etc.) rather than adding/removing by ID, so a
 * stale live task doc (missing updates already on disk) must be merged via
 * resolveLiveDocForEdit before the mutation proceeds - the same protection
 * chat-channel-handlers.ts's updateChannel and comment-handlers.ts's
 * updateThread/updateReply already have.
 */

import * as Y from 'yjs';
import type { IpcMainInvokeEvent } from 'electron';
import { NoteDoc } from '@shared/crdt';
import { handleUpdateTask } from '../../handlers/task-handlers';
import type { HandlerContext } from '../../handlers/types';

const TASK_ID = 'task-1';
const mockEvent = {} as IpcMainInvokeEvent;

function makeLiveAndDisk() {
  const disk = new NoteDoc(TASK_ID);
  const updates: Uint8Array[] = [];
  disk.doc.on('update', (u: Uint8Array) => updates.push(u));
  disk.initializeNote({
    id: TASK_ID,
    created: 1,
    modified: 1,
    sdId: 'sd-1',
    folderId: null,
    deleted: false,
    pinned: false,
    isTask: true,
    title: 'Original title',
    projectId: 'project-1',
    stateId: 'state-1',
    priority: null,
    typeId: null,
    typeIds: [],
    parentTaskId: null,
    boardPositions: null,
    listPosition: null,
    folderListPosition: null,
    assigneeId: null,
  });
  // The disk-only edit: live below will be missing this.
  disk.updateMetadata({ priority: 3 });

  const liveDoc = new Y.Doc({ guid: TASK_ID });
  // live has init but is missing the priority update.
  updates.slice(0, -1).forEach((u) => Y.applyUpdate(liveDoc, u));
  const live = new NoteDoc(TASK_ID, liveDoc);
  return { disk, live };
}

function buildCtx(opts: {
  live: NoteDoc;
  readDiskState: jest.Mock;
  reloadNote: jest.Mock;
}): HandlerContext {
  return {
    database: {
      getTaskRepository: jest.fn().mockReturnValue({
        getTask: jest.fn().mockResolvedValue({ id: TASK_ID, sdId: 'sd-1', projectId: 'project-1' }),
        updateTask: jest
          .fn()
          .mockImplementation((id: string, updates: Record<string, unknown>) =>
            Promise.resolve({ id, projectId: 'project-1', ...updates })
          ),
        getBlockedByTasks: jest.fn().mockResolvedValue([]),
      }),
    },
    storageManager: {
      readDiskState: opts.readDiskState,
    },
    crdtManager: {
      loadNote: jest.fn().mockResolvedValue(undefined),
      unloadNote: jest.fn().mockResolvedValue(undefined),
      getNoteDoc: jest.fn(() => opts.live),
      getDocument: jest.fn(() => opts.live.doc),
      reloadNote: opts.reloadNote,
    },
    broadcastToAll: jest.fn(),
    eventBus: { emit: jest.fn() },
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
  } as unknown as HandlerContext;
}

describe('task:update stale live doc guard (gh#92)', () => {
  it('merges disk state into the live task doc before updating when stale', async () => {
    const { disk, live } = makeLiveAndDisk();
    const readDiskState = jest.fn().mockImplementation(async () => {
      const clone = new Y.Doc();
      Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk.doc));
      return clone;
    });
    const reloadNote = jest.fn(async () => {
      Y.applyUpdate(live.doc, Y.encodeStateAsUpdate(disk.doc));
    });
    const ctx = buildCtx({ live, readDiskState, reloadNote });

    await handleUpdateTask(ctx)(mockEvent, TASK_ID, { title: 'New title' } as never);

    expect(reloadNote).toHaveBeenCalledWith(TASK_ID);
    // The disk-only `priority: 3` update must have been merged in, not discarded.
    expect(live.getMetadata()?.priority).toBe(3);
    expect(live.getMetadata()?.title).toBe('New title');
  });

  it('updates normally without reloading when the live doc is already fresh', async () => {
    const { disk, live } = makeLiveAndDisk();
    Y.applyUpdate(live.doc, Y.encodeStateAsUpdate(disk.doc));
    const readDiskState = jest.fn().mockImplementation(async () => {
      const clone = new Y.Doc();
      Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk.doc));
      return clone;
    });
    const reloadNote = jest.fn();
    const ctx = buildCtx({ live, readDiskState, reloadNote });

    await handleUpdateTask(ctx)(mockEvent, TASK_ID, { title: 'New title' } as never);

    expect(reloadNote).not.toHaveBeenCalled();
  });

  it('refuses the update instead of mutating the doc when the merge fails', async () => {
    const { disk, live } = makeLiveAndDisk();
    const readDiskState = jest.fn().mockImplementation(async () => {
      const clone = new Y.Doc();
      Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk.doc));
      return clone;
    });
    const reloadNote = jest.fn().mockRejectedValue(new Error('disk read failed'));
    const ctx = buildCtx({ live, readDiskState, reloadNote });
    const originalTitle = live.getMetadata()?.title;

    await expect(
      handleUpdateTask(ctx)(mockEvent, TASK_ID, { title: 'New title' } as never)
    ).rejects.toThrow(/Refusing to edit/);

    expect(live.getMetadata()?.title).toEqual(originalTitle);
  });
});

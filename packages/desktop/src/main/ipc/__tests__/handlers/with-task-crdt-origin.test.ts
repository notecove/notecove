/**
 * Tests that `withTaskCrdt`'s `cliOriginated` parameter is correctly threaded through to
 * its callback, so Phase 4 (notification rule evaluation) can later distinguish a
 * CLI/MCP-originated task mutation from one made via the renderer's own IPC handlers.
 *
 * Every existing IPC call site calls `withTaskCrdt(ctx, task, fn)` with no 4th argument
 * (confirmed by inspection), so the "IPC path" case below mirrors that call shape exactly.
 */

import { withTaskCrdt } from '../../handlers/task-handlers';
import type { HandlerContext } from '../../handlers/types';
import type { Task } from '@notecove/shared';

function buildCtx(noteDoc: { hasMetadata: jest.Mock; initializeNote: jest.Mock }) {
  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn().mockReturnValue(noteDoc),
    unloadNote: jest.fn().mockResolvedValue(undefined),
  };

  return {
    crdtManager,
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
  } as unknown as HandlerContext;
}

function buildTask(): Task {
  return {
    id: 'task-1',
    sdId: 'sd-1',
  } as unknown as Task;
}

describe('withTaskCrdt — cliOriginated propagation', () => {
  it('tags a CLI-originated mutation as true when explicitly passed', async () => {
    const noteDoc = { hasMetadata: jest.fn().mockReturnValue(true), initializeNote: jest.fn() };
    const ctx = buildCtx(noteDoc);
    const task = buildTask();

    let seen: boolean | undefined;
    await withTaskCrdt(
      ctx,
      task,
      (_noteDoc, cliOriginated) => {
        seen = cliOriginated;
      },
      true
    );

    expect(seen).toBe(true);
  });

  it('leaves an IPC-handler-style mutation (no 4th argument) untagged', async () => {
    const noteDoc = { hasMetadata: jest.fn().mockReturnValue(true), initializeNote: jest.fn() };
    const ctx = buildCtx(noteDoc);
    const task = buildTask();

    let seen: boolean | undefined;
    await withTaskCrdt(ctx, task, (_noteDoc, cliOriginated) => {
      seen = cliOriginated;
    });

    expect(seen).toBe(false);
  });
});

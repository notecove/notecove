/**
 * notifyTaskCommentCountChanged re-fetches the task row (whose commentCount is a live
 * SQL subquery over comment_threads) and re-broadcasts it on the existing colon-syntax
 * `task:updated` channel (see ADR/integration/event-naming-convention.md), so any comment
 * mutation that changes the thread count refreshes Kanban/Task List cards without a new
 * event type.
 */

import { notifyTaskCommentCountChanged } from '../task-comment-count-notify';

describe('notifyTaskCommentCountChanged', () => {
  it('broadcasts task:updated with the fresh task when noteId is a task', async () => {
    const freshTask = { id: 'note-1', commentCount: 3 };
    const taskRepo = {
      getTask: jest.fn().mockResolvedValue(freshTask),
    };
    const broadcastToAll = jest.fn();

    await notifyTaskCommentCountChanged(taskRepo as never, 'note-1', broadcastToAll);

    expect(taskRepo.getTask).toHaveBeenCalledWith('note-1');
    expect(broadcastToAll).toHaveBeenCalledTimes(1);
    expect(broadcastToAll).toHaveBeenCalledWith('task:updated', { task: freshTask });
  });

  it('does not broadcast when noteId is not a task', async () => {
    const taskRepo = {
      getTask: jest.fn().mockResolvedValue(null),
    };
    const broadcastToAll = jest.fn();

    await notifyTaskCommentCountChanged(taskRepo as never, 'note-1', broadcastToAll);

    expect(broadcastToAll).not.toHaveBeenCalled();
  });
});

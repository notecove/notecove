import type { TaskRepository } from '../database/task-repository';

type BroadcastToAll = (channel: string, ...args: unknown[]) => void;

/**
 * Re-fetch a task's row (whose commentCount is a live SQL subquery over comment_threads)
 * and re-broadcast it on the existing `task:updated` channel, so Kanban/Task List cards
 * refresh their comment-count badge. No-ops when noteId is not a task.
 *
 * Call this after any mutation that adds or removes a comment_threads row (thread add or
 * delete — replies, reactions and resolve don't change that row count).
 */
export async function notifyTaskCommentCountChanged(
  taskRepo: TaskRepository,
  noteId: string,
  broadcastToAll: BroadcastToAll
): Promise<void> {
  const task = await taskRepo.getTask(noteId);
  if (task) {
    broadcastToAll('task:updated', { task });
  }
}

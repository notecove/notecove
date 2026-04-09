/**
 * Rewrites all SQL-layer references from an old task ID to a new task ID.
 *
 * Used during cross-SD task moves where the task gets a new ID on the
 * destination SD. Updates:
 * - note_task_links: note→task references
 * - task_relationships: blocker/discovered-from references
 * - tasks.parent_task_id: child task parent references
 */

import type { EntityId, DatabaseAdapter } from '@notecove/shared';

export async function rewriteTaskReferencesForMove(
  oldTaskId: EntityId,
  newTaskId: EntityId,
  database: { getAdapter(): DatabaseAdapter }
): Promise<void> {
  const adapter = database.getAdapter();

  // Rewrite note_task_links: any note/task body that linked to oldTaskId
  await adapter.exec('UPDATE note_task_links SET target_task_id = ? WHERE target_task_id = ?', [
    newTaskId,
    oldTaskId,
  ]);

  // Rewrite task_relationships where oldTaskId is the subject
  await adapter.exec('UPDATE task_relationships SET task_id = ? WHERE task_id = ?', [
    newTaskId,
    oldTaskId,
  ]);

  // Rewrite task_relationships where oldTaskId is the related task
  await adapter.exec(
    'UPDATE task_relationships SET related_task_id = ? WHERE related_task_id = ?',
    [newTaskId, oldTaskId]
  );

  // Rewrite parent_task_id for child tasks
  await adapter.exec('UPDATE tasks SET parent_task_id = ? WHERE parent_task_id = ?', [
    newTaskId,
    oldTaskId,
  ]);

  // Rewrite [[T:oldId|...]] references in note/task content_text fields
  await adapter.exec(
    `UPDATE notes
     SET content_text = REPLACE(content_text, '[[T:' || ? || '|', '[[T:' || ? || '|')
     WHERE content_text LIKE '%[[T:' || ? || '|%'`,
    [oldTaskId, newTaskId, oldTaskId]
  );
}

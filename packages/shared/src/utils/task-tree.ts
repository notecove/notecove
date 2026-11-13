/**
 * Returns the set of IDs for a task and all its descendants (BFS over parentTaskId links).
 * Always includes focusId itself even if it doesn't appear in allTasks.
 */
export function getDescendantIds(
  focusId: string,
  allTasks: ReadonlyArray<{ id: string; parentTaskId?: string | null }>
): Set<string> {
  const childrenByParent = new Map<string, string[]>();
  for (const task of allTasks) {
    if (task.parentTaskId) {
      let kids = childrenByParent.get(task.parentTaskId);
      if (!kids) {
        kids = [];
        childrenByParent.set(task.parentTaskId, kids);
      }
      kids.push(task.id);
    }
  }

  const result = new Set<string>();
  const queue: string[] = [focusId];
  while (queue.length > 0) {
    const id = queue.shift();
    if (id === undefined) {
      break;
    }
    result.add(id);
    const kids = childrenByParent.get(id);
    if (kids) {
      for (const kid of kids) {
        if (!result.has(kid)) {
          queue.push(kid);
        }
      }
    }
  }
  return result;
}

/**
 * Column-id rule for duplicating a Kanban board (GH #102).
 *
 * A cloned board gets fresh ids so it never collides with its source. State-based columns are the
 * exception: a column's id must equal its `stateId` (the rest of the app relies on that identity),
 * so those keep it. Custom columns get a brand new id. This is the one place that rule is written,
 * so the desktop "Duplicate Board" action and the CLI/server `duplicate` path can't drift apart.
 */
import type { KanbanColumnConfig } from '../types/project-types.js';
import { generateBase32Id } from './id-generation.js';

export function cloneBoardColumns(
  columns: ReadonlyArray<KanbanColumnConfig>
): KanbanColumnConfig[] {
  return columns.map((col) =>
    col.stateId !== undefined ? { ...col, id: col.stateId } : { ...col, id: generateBase32Id() }
  );
}

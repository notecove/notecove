/**
 * useProjectAdhocFilter
 *
 * Combines the two sources of ad hoc project filtering into one:
 *  - typed operators in the search box (`state:todo tag:urgent under:PRJ-12 ...`)
 *  - the structured filter chosen in the filter popover (session-only, per project window)
 *
 * Both are ANDed. The remaining free text (operators removed) is what text search should use.
 */

import { useCallback, useMemo } from 'react';
import type { KanbanColumnFilter } from '@notecove/shared';
import { useProjectStates, useProjectTypes, useProjectTasks } from './useTasks';
import { useNoteTags } from './useNoteTags';
import {
  parseAdhocQuery,
  applyAdhocFilter,
  hasAdhocCriteria,
  type AdhocContext,
  type AdhocTask,
} from '../utils/project-adhoc-filter';

export interface ProjectAdhocFilter {
  /** Free text left after removing recognised operators */
  text: string;
  /** Active filters (typed + popover), each applied independently (AND) */
  filters: KanbanColumnFilter[];
  /** Operator tokens that could not be resolved (they stay in `text`) */
  unresolved: string[];
  /** True if any structured filter criterion is active */
  active: boolean;
  /** Keep only the tasks that pass every active filter */
  apply: <T extends AdhocTask>(tasks: T[]) => T[];
  /** Tasks offered in the "subtree of" picker */
  pickerTasks: Array<{ id: string; slug: string; title: string }>;
}

const EMPTY_FILTER: KanbanColumnFilter = {};

/** A null projectId skips all data loading; the result is then meaningless (see useResolvedAdhocFilter). */
export function useProjectAdhocFilter(
  projectId: string | null,
  searchQuery: string,
  popoverFilter: KanbanColumnFilter = EMPTY_FILTER
): ProjectAdhocFilter {
  const { states } = useProjectStates(projectId);
  const { types } = useProjectTypes(projectId);
  const { tasks: rawTasks } = useProjectTasks(projectId);
  const tasks = useMemo(() => rawTasks.filter((t) => t != null), [rawTasks]);

  const parsed = useMemo(() => {
    const ctx: AdhocContext = { states, types, tasks };
    return parseAdhocQuery(searchQuery, ctx);
  }, [searchQuery, states, types, tasks]);

  const filters = useMemo(
    () => [parsed.filter, popoverFilter].filter((f) => hasAdhocCriteria(f)),
    [parsed.filter, popoverFilter]
  );

  // Tags are only needed when a tag criterion is active
  const needsTags = filters.some(
    (f) => (f.tagIds?.length ?? 0) > 0 || (f.excludeTagIds?.length ?? 0) > 0
  );
  const tagsMap = useNoteTags(needsTags ? tasks.map((t) => t.id) : []);

  const apply = useCallback(
    <T extends AdhocTask>(list: T[]): T[] => {
      const ctx: AdhocContext = { states, types, tasks, tagsMap };
      return filters.reduce((acc, f) => applyAdhocFilter(acc, f, ctx), list);
    },
    [filters, states, types, tasks, tagsMap]
  );

  const pickerTasks = useMemo(
    () => tasks.map((t) => ({ id: t.id, slug: t.slug.short, title: t.title })),
    [tasks]
  );

  return {
    text: parsed.text,
    filters,
    unresolved: parsed.unresolved,
    active: filters.length > 0,
    apply,
    pickerTasks,
  };
}

/** Screen-reader message for the number of tasks left after filtering ('' when not filtering) */
export function filterResultMessage(filtering: boolean, count: number): string {
  if (!filtering) return '';
  if (count === 0) return 'No tasks match';
  return `${count} ${count === 1 ? 'task matches' : 'tasks match'}`;
}

/**
 * Use the filter shared by the project window when given, otherwise compute one locally.
 * Lets ProjectWindow run the hook once for its header and views while the views still work
 * standalone.
 */
export function useResolvedAdhocFilter(
  shared: ProjectAdhocFilter | undefined,
  projectId: string,
  searchQuery: string,
  popoverFilter: KanbanColumnFilter = EMPTY_FILTER
): ProjectAdhocFilter {
  const own = useProjectAdhocFilter(shared ? null : projectId, searchQuery, popoverFilter);
  return shared ?? own;
}

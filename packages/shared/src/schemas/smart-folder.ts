/**
 * SmartFolder family schema (gh#123).
 *
 * Unifies two previously-incompatible shapes (confirmed via Phase 9 Q&A):
 * GET /cli/smart-folders and GET /cli/smart-folders/:id used to return
 * filter/sort as raw JSON-string fields (filterJson/sortJson) straight off
 * the SQLite cache row, while POST /cli/smart-folders (create) returned the
 * same conceptual folder from the CRDT layer with parsed filter/sort
 * objects — two incompatible shapes for the same "smart folder" concept.
 * The desktop projection helper (smart-folder-response.ts) now parses
 * filterJson/sortJson for list/show so every endpoint returns this one
 * SmartFolderSchema shape, matching the CRDT SmartFolder type
 * (packages/shared/src/types/smart-folder-types.ts).
 *
 * The query-result shape (SmartFolderQueryResultSchema/ResponseSchema below)
 * is a direct reuse of SearchAdvancedResultSchema/ResponseSchema: GET
 * /cli/smart-folders/:id/query used to return raw, unprojected snake_case
 * SQL rows straight from packages/shared/src/filters/query-builder.ts (an
 * ADR/integration/cli-json-output-conventions.md rule-2 violation, and the
 * same class of leak search's advanced path had before the gh#118 fix). The
 * desktop fix mirrors the adhoc-search endpoint's projection exactly, so
 * the two endpoints produce byte-for-byte the same output shape — hence the
 * reuse here rather than a structurally-duplicate schema.
 */
import { z } from 'zod';
import { SMART_FOLDER_ICONS, SORT_FIELDS } from '../types/smart-folder-types.js';
import { SearchAdvancedResultSchema, SearchAdvancedResponseSchema } from './search-result.js';

export const SmartFolderIconSchema = z.enum(SMART_FOLDER_ICONS);

export const SortFieldSchema = z.enum(SORT_FIELDS);

export const SortConfigSchema = z.strictObject({
  field: SortFieldSchema,
  direction: z.enum(['asc', 'desc']),
  secondaryField: SortFieldSchema.optional(),
  secondaryDirection: z.enum(['asc', 'desc']).optional(),
});

export const TaskFilterConfigSchema = z.strictObject({
  projectIds: z.array(z.string()).nullable(),
  stateIds: z.array(z.string()).nullable(),
  statesByProject: z.record(z.string(), z.array(z.string())).nullable().optional(),
  isTerminal: z.boolean().nullable(),
  typeIds: z.array(z.string()).nullable(),
  typesByProject: z.record(z.string(), z.array(z.string())).nullable().optional(),
  minPriority: z.number().nullable(),
  maxPriority: z.number().nullable(),
  hasParent: z.boolean().nullable(),
  hasChildren: z.boolean().nullable(),
  hasBlockers: z.boolean().nullable(),
  hasUncompletedBlockers: z.boolean().nullable(),
});

export const FilterConfigSchema = z.strictObject({
  version: z.literal(1),
  itemTypes: z.array(z.enum(['note', 'task'])),
  folderIds: z.array(z.string()).nullable(),
  includeSubfolders: z.boolean(),
  tagFilter: z
    .strictObject({
      includeTagIds: z.array(z.string()).nullable(),
      excludeTagIds: z.array(z.string()).nullable(),
      includeTagNames: z.array(z.string()).nullable().optional(),
      excludeTagNames: z.array(z.string()).nullable().optional(),
    })
    .nullable(),
  task: TaskFilterConfigSchema.optional(),
  textSearch: z.string().nullable(),
  semanticQuery: z.string().nullable().optional(),
  noteIdAllowList: z.array(z.string()).nullable().optional(),
  createdAfter: z.number().nullable(),
  createdBefore: z.number().nullable(),
  modifiedAfter: z.number().nullable(),
  modifiedBefore: z.number().nullable(),
  combineMode: z.enum(['and', 'or']),
});

export const SmartFolderSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  icon: SmartFolderIconSchema,
  filter: FilterConfigSchema,
  sort: SortConfigSchema,
  sdId: z.string(),
  created: z.number(),
  modified: z.number(),
  deleted: z.boolean(),
  order: z.number(),
});
export type SmartFolderResponse = z.infer<typeof SmartFolderSchema>;

export const SmartFolderListResponseSchema = z.array(SmartFolderSchema);

export const SmartFolderQueryResultSchema = SearchAdvancedResultSchema;
export const SmartFolderQueryResponseSchema = SearchAdvancedResponseSchema;

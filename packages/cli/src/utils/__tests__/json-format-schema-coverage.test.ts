/**
 * gh#123 Phase 13: closes the drift risk in json-format.ts's hand-written
 * FORMAT constants (ADR/integration/cli-json-output-conventions.md Rule 1)
 * without retiring them -- their prose (enum meanings, pagination notes,
 * cross-references) is still the best human/LLM-facing reference and isn't
 * fully recoverable from a bare JSON Schema.
 *
 * For the subset of FORMAT constants that are a single, self-contained
 * "Returns: X" field table (not a delta reference like "same fields as task
 * list, plus:", a CLI usage manual, or batch-input documentation), this test
 * extracts every field name the constant documents and asserts it exists
 * somewhere in the real schema's property tree (recursively, since several
 * constants document nested types inline, e.g. CommentThread, State, Board).
 * This is intentionally one-directional (documented -> real), not a
 * completeness check: it catches a stale/renamed/removed field name still
 * claimed in the docs, which is the actual historical bug pattern (a
 * correct-looking format string that is nonetheless a lie about the code).
 *
 * Constants left out of IN_SCOPE_FORMATS (TASK_SHOW_FORMAT, TASK_CREATE_FORMAT,
 * TASK_CHANGE_FORMAT, SEARCH_FORMAT, BOARD_CREATE_FORMAT, BOARD_DUPLICATE_FORMAT,
 * BOARD_CHANGE_FORMAT) mix in delta references, CLI usage manuals, or
 * batch-input shapes alongside (or instead of) a response field table --
 * remain reviewed by hand per Rule 1, same as before gh#123.
 */
import { z } from 'zod';
import * as jsonFormatModule from '../json-format.js';
import * as schemas from '@notecove/shared/schemas';
import { toJsonSchema } from '@notecove/shared/schemas';

const IN_SCOPE_FORMATS: Record<string, string> = {
  TASK_LIST_FORMAT: 'TaskListResponseSchema',
  NOTE_LIST_FORMAT: 'NoteListResponseSchema',
  NOTE_HEADINGS_FORMAT: 'NoteHeadingsResultSchema',
  FOLDER_LIST_FORMAT: 'FolderListResponseSchema',
  SD_LIST_FORMAT: 'SdListResultSchema',
  PROJECT_LIST_FORMAT: 'ProjectListResponseSchema',
  TASK_INBOUND_LINKS_FORMAT: 'TaskInboundLinksResultSchema',
  NOTE_CREATE_FORMAT: 'NoteCacheSchema',
  NOTE_SHOW_FORMAT: 'NoteShowResponseSchema',
  PROJECT_SHOW_FORMAT: 'ProjectShowResponseSchema',
  BOARD_LIST_FORMAT: 'BoardListResponseSchema',
  BOARD_SHOW_FORMAT: 'BoardResponseSchema',
  PROJECT_CHANGE_FORMAT: 'ProjectChangeResponseSchema',
  AGENT_INSTRUCTIONS_FORMAT: 'AgentInstructionsDataSchema',
};

function flattenFieldNames(node: unknown, acc: Set<string> = new Set()): Set<string> {
  if (!node || typeof node !== 'object') return acc;
  const obj = node as Record<string, unknown>;
  if (obj.properties && typeof obj.properties === 'object') {
    for (const [key, sub] of Object.entries(obj.properties as Record<string, unknown>)) {
      acc.add(key);
      flattenFieldNames(sub, acc);
    }
  }
  if (obj.items) flattenFieldNames(obj.items, acc);
  for (const combinator of ['anyOf', 'oneOf', 'allOf'] as const) {
    const arr = obj[combinator];
    if (Array.isArray(arr)) {
      for (const sub of arr) flattenFieldNames(sub, acc);
    }
  }
  return acc;
}

/**
 * Only the field-table portion: stop at the first un-indented Note(s): line,
 * or at KanbanColumnFilter/ColumnSort -- these describe the *parsed* shape of
 * a `filter`/`sort` string field (JSON-encoded in the real response, so its
 * inner shape isn't a real nested schema field) for caller convenience, not
 * additional response fields.
 */
function extractDocumentedFields(formatText: string): string[] {
  const truncated = formatText.split(/\n(?:Note:|Notes:|KanbanColumnFilter \(|ColumnSort \()/)[0];
  const fields: string[] = [];
  const rowPattern = /^[ \t]{2,}([A-Za-z_][\w.[\]]*)[ \t]{2,}\S/gm;
  let m: RegExpExecArray | null;
  while ((m = rowPattern.exec(truncated))) {
    fields.push(m[1]);
  }
  return fields;
}

describe('json-format.ts field cross-check against real schemas (gh#123 Phase 13)', () => {
  describe.each(Object.entries(IN_SCOPE_FORMATS))('%s', (constantName, schemaName) => {
    it(`every field it documents exists somewhere in ${schemaName}`, () => {
      const formatText = (jsonFormatModule as unknown as Record<string, string>)[constantName];
      expect(typeof formatText).toBe('string');

      const schema = (schemas as unknown as Record<string, unknown>)[schemaName];
      expect(schema).toBeInstanceOf(z.ZodType);
      const jsonSchema = toJsonSchema(schema as z.ZodType);
      const realFieldNames = flattenFieldNames(jsonSchema);

      const documentedFields = extractDocumentedFields(formatText);
      expect(documentedFields.length).toBeGreaterThan(0);

      const missing = documentedFields.filter((field) => {
        const segments = field.split(/[.[\]]+/).filter(Boolean);
        return segments.some((seg) => !realFieldNames.has(seg));
      });
      expect(missing).toEqual([]);
    });
  });
});

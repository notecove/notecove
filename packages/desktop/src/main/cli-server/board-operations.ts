import type { ProjectsDoc } from '@shared/crdt';
import type { EntityId, KanbanBoardConfig, KanbanColumnConfig } from '@notecove/shared';
import {
  BoardValidationError,
  assertUniqueColumns,
  buildBoard,
  buildColumn,
  normalizeFilter,
  normalizeSort,
  validateBoardName,
  validateBoardType,
  type ProjectRefs,
} from './board-validation';

/** Thrown for an unknown board/column id (mapped to HTTP 404). */
export class BoardNotFoundError extends Error {}

const BOARD_OPERATIONS = [
  'addBoard',
  'updateBoard',
  'removeBoard',
  'duplicateBoard',
  'addColumn',
  'updateColumn',
  'removeColumn',
] as const;
export type BoardOperation = (typeof BOARD_OPERATIONS)[number];

export function isBoardOperation(op: string): op is BoardOperation {
  return (BOARD_OPERATIONS as readonly string[]).includes(op);
}

export interface BoardOperationBody {
  boardId?: string;
  columnId?: string;
  board?: unknown;
  column?: unknown;
  updates?: unknown;
  /** duplicateBoard only: name for the copy (default: "Copy of {source name}") */
  name?: string;
}

export interface BoardOperationResult {
  /** Board after the change (undefined after removeBoard). */
  board?: KanbanBoardConfig;
  /** Column added/updated by a column operation. */
  column?: KanbanColumnConfig | undefined;
  warnings: string[];
  /** Which board event the caller should emit/broadcast. */
  event: { kind: 'added' | 'updated' | 'deleted'; boardId: string; updates?: unknown };
}

function requireString(value: unknown, what: string, operation: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new BoardValidationError(`${what} is required for ${operation}`);
  }
  return value;
}

function findBoard(doc: ProjectsDoc, projectId: EntityId, boardId: string): KanbanBoardConfig {
  const board = doc.extractBoards(projectId).find((b) => b.id === boardId);
  if (!board) throw new BoardNotFoundError(`Board not found: ${boardId}`);
  return board;
}

/**
 * Apply a board/column operation to the ProjectsDoc. All ids are generated here. Throws
 * BoardValidationError (400) or BoardNotFoundError (404) before mutating anything.
 */
export function applyBoardOperation(
  operation: BoardOperation,
  doc: ProjectsDoc,
  projectId: EntityId,
  body: BoardOperationBody
): BoardOperationResult {
  const states = doc.extractStates(projectId);
  const types = doc.extractTypes(projectId);
  const refs: ProjectRefs = {
    stateIds: new Set(states.map((s) => s.id)),
    typeIds: new Set(types.map((t) => t.id)),
  };
  const warnings: string[] = [];
  const refreshed = (boardId: string) => findBoard(doc, projectId, boardId);

  switch (operation) {
    case 'addBoard': {
      const board = buildBoard(body.board, refs, states, warnings);
      doc.addBoard(projectId, board);
      return { board: refreshed(board.id), warnings, event: { kind: 'added', boardId: board.id } };
    }

    case 'duplicateBoard': {
      // Source lookup and the add happen in one synchronous pass over the doc (no await in
      // between), so this can't race a concurrent change to or removal of the source board
      // the way a separate read-then-write from the CLI could.
      const boardId = requireString(body.boardId, 'boardId', operation);
      const source = findBoard(doc, projectId, boardId);
      const name =
        typeof body.name === 'string' && body.name.trim() !== ''
          ? body.name
          : `Copy of ${source.name}`;
      const columns = source.columns.map((col) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { id, ...columnWithoutId } = col;
        return columnWithoutId;
      });
      const board = buildBoard(
        { name, boardType: source.boardType, columns },
        refs,
        states,
        warnings
      );
      doc.addBoard(projectId, board);
      return { board: refreshed(board.id), warnings, event: { kind: 'added', boardId: board.id } };
    }

    case 'updateBoard': {
      const boardId = requireString(body.boardId, 'boardId', operation);
      if (typeof body.updates !== 'object' || body.updates === null) {
        throw new BoardValidationError('updates is required for updateBoard');
      }
      const updates = body.updates as Record<string, unknown>;
      const existing = findBoard(doc, projectId, boardId);

      const name = updates['name'] === undefined ? undefined : validateBoardName(updates['name']);
      const boardType =
        updates['boardType'] === undefined ? undefined : validateBoardType(updates['boardType']);
      const effectiveType = boardType ?? existing.boardType;
      if (boardType !== undefined && boardType !== existing.boardType && !updates['columns']) {
        throw new BoardValidationError(
          'changing boardType requires a replacement set of columns (columns)'
        );
      }

      let columns: KanbanColumnConfig[] | undefined;
      if (updates['columns'] !== undefined) {
        if (!Array.isArray(updates['columns'])) {
          throw new BoardValidationError('updates.columns must be an array');
        }
        const existingIds = new Set(existing.columns.map((c) => c.id));
        columns = updates['columns'].map((c: unknown, i: number) =>
          buildColumn(c, effectiveType, refs, i, warnings, existingIds)
        );
        assertUniqueColumns(columns);
      }

      doc.updateBoard(projectId, boardId, {
        ...(name !== undefined && { name }),
        ...(boardType !== undefined && { boardType }),
      });
      if (columns) {
        if (effectiveType !== existing.boardType) {
          // Column shape differs between types (stateId vs filter): start from scratch.
          for (const col of existing.columns) doc.removeColumn(projectId, boardId, col.id);
          for (const col of columns) doc.addColumn(projectId, boardId, col);
        } else {
          // Same type: edit kept columns in place so concurrent edits and sync see a minimal
          // change, instead of a transient board with no columns.
          const keptIds = new Set(columns.map((c) => c.id));
          for (const col of existing.columns) {
            if (!keptIds.has(col.id)) doc.removeColumn(projectId, boardId, col.id);
          }
          const oldIds = new Set(existing.columns.map((c) => c.id));
          for (const col of columns) {
            if (!oldIds.has(col.id)) {
              doc.addColumn(projectId, boardId, col);
            } else {
              doc.updateColumn(projectId, boardId, col.id, {
                name: col.name,
                order: col.order,
                ...(col.color !== undefined && { color: col.color }),
                // the doc cannot unset a key; '{}' (match everything) is how a filter is cleared
                ...(effectiveType === 'custom' && { filter: col.filter ?? '{}' }),
                // '' deletes the key: a replacement that omits the sort clears it
                sort: col.sort ?? '',
              });
            }
          }
        }
      }
      return {
        board: refreshed(boardId),
        warnings,
        event: { kind: 'updated', boardId, updates },
      };
    }

    case 'removeBoard': {
      const boardId = requireString(body.boardId, 'boardId', operation);
      findBoard(doc, projectId, boardId);
      doc.removeBoard(projectId, boardId);
      return { warnings, event: { kind: 'deleted', boardId } };
    }

    case 'addColumn': {
      const boardId = requireString(body.boardId, 'boardId', operation);
      if (body.column === undefined) {
        throw new BoardValidationError('column is required for addColumn');
      }
      const existing = findBoard(doc, projectId, boardId);
      const nextOrder =
        existing.columns.length > 0 ? Math.max(...existing.columns.map((c) => c.order)) + 1 : 0;
      const column = buildColumn(body.column, existing.boardType, refs, nextOrder, warnings);
      if (existing.columns.some((c) => c.id === column.id)) {
        throw new BoardValidationError(`Board already has a column for state ${column.stateId}`);
      }
      doc.addColumn(projectId, boardId, column);
      return {
        board: refreshed(boardId),
        column,
        warnings,
        event: { kind: 'updated', boardId, updates: { addColumn: column.id } },
      };
    }

    case 'updateColumn': {
      const boardId = requireString(body.boardId, 'boardId', operation);
      const columnId = requireString(body.columnId, 'columnId', operation);
      if (typeof body.updates !== 'object' || body.updates === null) {
        throw new BoardValidationError('updates is required for updateColumn');
      }
      const updates = body.updates as Record<string, unknown>;
      const existing = findBoard(doc, projectId, boardId);
      if (!existing.columns.some((c) => c.id === columnId)) {
        throw new BoardNotFoundError(`Column not found: ${columnId}`);
      }

      const patch: Partial<Omit<KanbanColumnConfig, 'id'>> = {};
      if (updates['name'] !== undefined) {
        if (typeof updates['name'] !== 'string' || updates['name'].trim() === '') {
          throw new BoardValidationError('column name must be a non-empty string');
        }
        patch.name = updates['name'].trim();
      }
      if (updates['color'] !== undefined) {
        if (typeof updates['color'] !== 'string') {
          throw new BoardValidationError('column color must be a string');
        }
        patch.color = updates['color'];
      }
      if (updates['order'] !== undefined) {
        if (typeof updates['order'] !== 'number') {
          throw new BoardValidationError('column order must be a number');
        }
        patch.order = updates['order'];
      }
      if (updates['stateId'] !== undefined) {
        throw new BoardValidationError(
          "a column's stateId cannot be changed; remove the column and add a new one"
        );
      }
      if (updates['filter'] !== undefined) {
        if (existing.boardType === 'state-based') {
          throw new BoardValidationError('state-based columns cannot have a filter');
        }
        // null / {} clears the filter ('{}' matches every task; the doc cannot unset a key)
        patch.filter =
          updates['filter'] === null
            ? '{}'
            : (normalizeFilter(updates['filter'], refs, warnings) ?? '{}');
      }

      if (updates['sort'] !== undefined) {
        // null clears; '' is how ProjectsDoc.updateColumn deletes the key
        patch.sort = updates['sort'] === null ? '' : normalizeSort(updates['sort']);
      }

      doc.updateColumn(projectId, boardId, columnId, patch);
      const board = refreshed(boardId);
      return {
        board,
        column: board.columns.find((c) => c.id === columnId),
        warnings,
        event: { kind: 'updated', boardId, updates: { updateColumn: columnId, ...patch } },
      };
    }

    case 'removeColumn': {
      const boardId = requireString(body.boardId, 'boardId', operation);
      const columnId = requireString(body.columnId, 'columnId', operation);
      const existing = findBoard(doc, projectId, boardId);
      if (!existing.columns.some((c) => c.id === columnId)) {
        throw new BoardNotFoundError(`Column not found: ${columnId}`);
      }
      doc.removeColumn(projectId, boardId, columnId);
      return {
        board: refreshed(boardId),
        warnings,
        event: { kind: 'updated', boardId, updates: { removeColumn: columnId } },
      };
    }
  }
}

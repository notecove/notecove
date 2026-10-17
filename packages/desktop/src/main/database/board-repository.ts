/**
 * Board Repository
 * Handles caching of Kanban board configurations
 *
 * Boards are stored in ProjectDoc CRDT and synced between devices.
 * This repository handles the local SQLite cache for efficient querying.
 */

import type {
  DatabaseAdapter,
  EntityId,
  KanbanBoardConfig,
  KanbanColumnConfig,
} from '@notecove/shared';

/**
 * Database row type for board queries
 */
interface BoardRow {
  id: string;
  project_id: string;
  name: string;
  board_type: 'state-based' | 'custom';
  sort_order: number;
}

/**
 * Database row type for column queries
 */
interface ColumnRow {
  id: string;
  board_id: string;
  project_id: string;
  name: string;
  sort_order: number;
  color: string | null;
  state_id: string | null;
  filter_json: string | null;
  sort_json: string | null;
}

export class BoardRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  // ============================================================================
  // Board CRUD
  // ============================================================================

  /**
   * Get all boards for a project
   */
  async getBoards(projectId: EntityId): Promise<KanbanBoardConfig[]> {
    const boardRows = await this.adapter.all<BoardRow>(
      'SELECT id, project_id, name, board_type, sort_order FROM kanban_boards WHERE project_id = ? ORDER BY sort_order',
      [projectId]
    );

    const boards: KanbanBoardConfig[] = [];
    for (const boardRow of boardRows) {
      const columns = await this.getColumns(projectId, boardRow.id);
      boards.push({
        id: boardRow.id,
        name: boardRow.name,
        boardType: boardRow.board_type,
        columns,
      });
    }

    return boards;
  }

  /**
   * Get a single board by ID
   */
  async getBoard(projectId: EntityId, boardId: string): Promise<KanbanBoardConfig | null> {
    const boardRow = await this.adapter.get<BoardRow>(
      'SELECT id, project_id, name, board_type, sort_order FROM kanban_boards WHERE project_id = ? AND id = ?',
      [projectId, boardId]
    );

    if (!boardRow) {
      return null;
    }

    const columns = await this.getColumns(projectId, boardId);
    return {
      id: boardRow.id,
      name: boardRow.name,
      boardType: boardRow.board_type,
      columns,
    };
  }

  /**
   * Upsert a board (insert or update)
   */
  async upsertBoard(projectId: EntityId, board: KanbanBoardConfig, sortOrder = 0): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO kanban_boards (id, project_id, name, board_type, sort_order)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (project_id, id) DO UPDATE SET
         name = excluded.name,
         board_type = excluded.board_type,
         sort_order = excluded.sort_order`,
      [board.id, projectId, board.name, board.boardType, sortOrder]
    );

    // Upsert columns
    await this.upsertColumns(projectId, board.id, board.columns);
  }

  /**
   * Delete a board and its columns
   */
  async deleteBoard(projectId: EntityId, boardId: string): Promise<void> {
    // Columns will be deleted via CASCADE
    await this.adapter.exec('DELETE FROM kanban_boards WHERE project_id = ? AND id = ?', [
      projectId,
      boardId,
    ]);
  }

  /**
   * Delete all boards for a project
   */
  async deleteAllBoards(projectId: EntityId): Promise<void> {
    await this.adapter.exec('DELETE FROM kanban_boards WHERE project_id = ?', [projectId]);
  }

  // ============================================================================
  // Column CRUD
  // ============================================================================

  /**
   * Get columns for a board
   */
  async getColumns(projectId: EntityId, boardId: string): Promise<KanbanColumnConfig[]> {
    const rows = await this.adapter.all<ColumnRow>(
      'SELECT id, board_id, project_id, name, sort_order, color, state_id, filter_json, sort_json FROM kanban_columns WHERE project_id = ? AND board_id = ? ORDER BY sort_order',
      [projectId, boardId]
    );

    return rows.map((row) => this.mapColumnRow(row));
  }

  /**
   * Upsert columns for a board (replaces all columns)
   */
  async upsertColumns(
    projectId: EntityId,
    boardId: string,
    columns: KanbanColumnConfig[]
  ): Promise<void> {
    // Delete existing columns
    await this.adapter.exec('DELETE FROM kanban_columns WHERE project_id = ? AND board_id = ?', [
      projectId,
      boardId,
    ]);

    // Insert new columns
    for (const column of columns) {
      await this.adapter.exec(
        `INSERT INTO kanban_columns (id, board_id, project_id, name, sort_order, color, state_id, filter_json, sort_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          column.id,
          boardId,
          projectId,
          column.name,
          column.order,
          column.color ?? null,
          column.stateId ?? null,
          column.filter ?? null,
          column.sort ?? null,
        ]
      );
    }
  }

  // ============================================================================
  // Sync Support
  // ============================================================================

  /**
   * Sync all boards from CRDT to cache
   * Replaces all existing cached boards for the project
   */
  async syncBoardsFromCrdt(projectId: EntityId, boards: KanbanBoardConfig[]): Promise<void> {
    await this.adapter.beginTransaction();
    try {
      // Delete all existing boards for this project
      await this.deleteAllBoards(projectId);

      // Insert all boards from CRDT
      for (let i = 0; i < boards.length; i++) {
        const board = boards[i];
        if (board) {
          await this.upsertBoard(projectId, board, i);
        }
      }

      await this.adapter.commit();
    } catch (error) {
      await this.adapter.rollback();
      throw error;
    }
  }

  // ============================================================================
  // Private Helpers
  // ============================================================================

  /**
   * Map database row to KanbanColumnConfig
   */
  private mapColumnRow(row: ColumnRow): KanbanColumnConfig {
    const column: KanbanColumnConfig = {
      id: row.id,
      name: row.name,
      order: row.sort_order,
    };

    if (row.state_id !== null) {
      column.stateId = row.state_id;
    }

    if (row.filter_json !== null) {
      column.filter = row.filter_json;
    }

    if (row.color !== null) {
      column.color = row.color;
    }

    if (row.sort_json !== null) {
      column.sort = row.sort_json;
    }

    return column;
  }
}

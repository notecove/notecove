/**
 * Task Board Position Repository
 * Handles caching of per-board task positions for custom Kanban boards
 *
 * Positions are stored in NoteDoc CRDT (boardPositions field) and synced between devices.
 * This repository handles the local SQLite cache for efficient querying.
 */

import type { DatabaseAdapter, EntityId, TaskBoardPosition } from '@notecove/shared';

/**
 * Database row type for position queries
 */
interface PositionRow {
  task_id: string;
  board_id: string;
  project_id: string;
  column_id: string | null;
  position: number;
}

/**
 * Task position with task ID for queries
 */
interface TaskPositionEntry {
  taskId: string;
  columnId: string | null;
  position: number;
}

export class TaskBoardPositionRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  // ============================================================================
  // Position CRUD
  // ============================================================================

  /**
   * Get position for a specific task on a specific board
   */
  async getTaskPosition(taskId: EntityId, boardId: string): Promise<TaskBoardPosition | null> {
    const row = await this.adapter.get<PositionRow>(
      'SELECT task_id, board_id, project_id, column_id, position FROM task_board_positions WHERE task_id = ? AND board_id = ?',
      [taskId, boardId]
    );

    if (!row) {
      return null;
    }

    return {
      columnId: row.column_id ?? '',
      position: row.position,
    };
  }

  /**
   * Get all positions for tasks on a board
   */
  async getPositionsForBoard(projectId: EntityId, boardId: string): Promise<TaskPositionEntry[]> {
    const rows = await this.adapter.all<PositionRow>(
      'SELECT task_id, board_id, project_id, column_id, position FROM task_board_positions WHERE project_id = ? AND board_id = ? ORDER BY position',
      [projectId, boardId]
    );

    return rows.map((row) => ({
      taskId: row.task_id,
      columnId: row.column_id,
      position: row.position,
    }));
  }

  /**
   * Get all positions for tasks in a specific column
   */
  async getPositionsForColumn(
    projectId: EntityId,
    boardId: string,
    columnId: string
  ): Promise<TaskPositionEntry[]> {
    const rows = await this.adapter.all<PositionRow>(
      'SELECT task_id, board_id, project_id, column_id, position FROM task_board_positions WHERE project_id = ? AND board_id = ? AND column_id = ? ORDER BY position',
      [projectId, boardId, columnId]
    );

    return rows.map((row) => ({
      taskId: row.task_id,
      columnId: row.column_id,
      position: row.position,
    }));
  }

  /**
   * Set or update position for a task on a board
   */
  async setTaskPosition(
    taskId: EntityId,
    projectId: EntityId,
    boardId: string,
    columnId: string,
    position: number
  ): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO task_board_positions (task_id, board_id, project_id, column_id, position)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (task_id, board_id) DO UPDATE SET
         column_id = excluded.column_id,
         position = excluded.position`,
      [taskId, boardId, projectId, columnId, position]
    );
  }

  /**
   * Remove position for a task on a board (revert to filter-based placement)
   */
  async removeTaskPosition(taskId: EntityId, boardId: string): Promise<void> {
    await this.adapter.exec('DELETE FROM task_board_positions WHERE task_id = ? AND board_id = ?', [
      taskId,
      boardId,
    ]);
  }

  /**
   * Remove all positions for a task (when task is deleted)
   */
  async removeAllPositionsForTask(taskId: EntityId): Promise<void> {
    await this.adapter.exec('DELETE FROM task_board_positions WHERE task_id = ?', [taskId]);
  }

  /**
   * Remove all positions for a board (when board is deleted)
   */
  async removeAllPositionsForBoard(projectId: EntityId, boardId: string): Promise<void> {
    await this.adapter.exec(
      'DELETE FROM task_board_positions WHERE project_id = ? AND board_id = ?',
      [projectId, boardId]
    );
  }

  // ============================================================================
  // Position Calculation Helpers
  // ============================================================================

  /**
   * Calculate position for inserting at the end of a column
   */
  async getNextPositionInColumn(
    projectId: EntityId,
    boardId: string,
    columnId: string
  ): Promise<number> {
    const result = await this.adapter.get<{ max_position: number | null }>(
      'SELECT MAX(position) as max_position FROM task_board_positions WHERE project_id = ? AND board_id = ? AND column_id = ?',
      [projectId, boardId, columnId]
    );

    return (result?.max_position ?? 0) + 1024;
  }

  /**
   * Calculate position for inserting between two tasks
   * Uses fractional positioning to avoid reordering all tasks
   */
  calculatePositionBetween(before: number | null, after: number | null): number {
    if (before === null && after === null) {
      return 1024; // Default starting position
    }
    if (before === null) {
      return (after ?? 1024) / 2;
    }
    if (after === null) {
      return before + 1024;
    }
    return (before + after) / 2;
  }

  // ============================================================================
  // Sync Support
  // ============================================================================

  /**
   * Sync all board positions from CRDT to cache for a single task
   */
  async syncPositionsFromCrdt(
    taskId: EntityId,
    projectId: EntityId,
    boardPositions: Record<string, TaskBoardPosition> | null
  ): Promise<void> {
    await this.adapter.beginTransaction();
    try {
      // Remove existing positions for this task
      await this.removeAllPositionsForTask(taskId);

      // Insert new positions from CRDT
      if (boardPositions) {
        for (const [boardId, position] of Object.entries(boardPositions)) {
          await this.setTaskPosition(
            taskId,
            projectId,
            boardId,
            position.columnId,
            position.position
          );
        }
      }

      await this.adapter.commit();
    } catch (error) {
      await this.adapter.rollback();
      throw error;
    }
  }
}

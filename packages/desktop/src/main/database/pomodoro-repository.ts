/**
 * Pomodoro Repository
 * Handles persistence of Pomodoro session records.
 */

import type { DatabaseAdapter, PomodoroSession } from '@notecove/shared';

export class PomodoroRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async saveSession(session: PomodoroSession): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO pomodoro_sessions (id, sd_id, start_time, end_time, word_count, session_type)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        session.id,
        session.sdId,
        session.startTime,
        session.endTime,
        session.wordCount,
        session.sessionType,
      ]
    );
  }

  async getSessions(sdId: string, limit: number): Promise<PomodoroSession[]> {
    const rows = await this.adapter.all<{
      id: string;
      sd_id: string;
      start_time: number;
      end_time: number;
      word_count: number;
      session_type: string;
    }>(
      `SELECT id, sd_id, start_time, end_time, word_count, session_type
       FROM pomodoro_sessions
       WHERE sd_id = ?
       ORDER BY start_time DESC
       LIMIT ?`,
      [sdId, limit]
    );

    const validTypes = new Set<string>(['work', 'short_break', 'long_break']);
    return rows
      .filter((row) => validTypes.has(row.session_type))
      .map((row) => ({
        id: row.id,
        sdId: row.sd_id,
        startTime: row.start_time,
        endTime: row.end_time,
        wordCount: row.word_count,
        sessionType: row.session_type as PomodoroSession['sessionType'],
      }));
  }
}

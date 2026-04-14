/**
 * PomodoroRepository Tests
 */

import { rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { BetterSqliteAdapter } from '../adapter';
import { SqliteDatabase } from '../database';
import { PomodoroRepository } from '../pomodoro-repository';
import type { PomodoroSession } from '@notecove/shared';

describe('PomodoroRepository', () => {
  let db: SqliteDatabase;
  let adapter: BetterSqliteAdapter;
  let dbPath: string;
  let repository: PomodoroRepository;

  const testSdId = 'test-sd-1';

  beforeEach(async () => {
    dbPath = join(tmpdir(), `test-pomodoro-repo-${Date.now()}-${Math.random()}.db`);
    adapter = new BetterSqliteAdapter(dbPath);
    db = new SqliteDatabase(adapter);
    await db.initialize();
    repository = new PomodoroRepository(adapter);
  });

  afterEach(async () => {
    await adapter.close();
    await rm(dbPath, { force: true });
  });

  describe('saveSession', () => {
    it('saves a work session', async () => {
      const session: PomodoroSession = {
        id: 'session-1',
        sdId: testSdId,
        startTime: 1000000,
        endTime: 1025000,
        wordCount: 347,
        sessionType: 'work',
      };

      await repository.saveSession(session);

      const sessions = await repository.getSessions(testSdId, 10);
      expect(sessions).toHaveLength(1);
      expect(sessions[0]!).toEqual(session);
    });

    it('saves a short_break session', async () => {
      const session: PomodoroSession = {
        id: 'session-2',
        sdId: testSdId,
        startTime: 1025000,
        endTime: 1030000,
        wordCount: 0,
        sessionType: 'short_break',
      };

      await repository.saveSession(session);

      const sessions = await repository.getSessions(testSdId, 10);
      expect(sessions).toHaveLength(1);
      expect(sessions[0]!.sessionType).toBe('short_break');
    });

    it('saves a long_break session', async () => {
      const session: PomodoroSession = {
        id: 'session-3',
        sdId: testSdId,
        startTime: 1030000,
        endTime: 1045000,
        wordCount: 0,
        sessionType: 'long_break',
      };

      await repository.saveSession(session);

      const sessions = await repository.getSessions(testSdId, 10);
      expect(sessions[0]!.sessionType).toBe('long_break');
    });
  });

  describe('getSessions', () => {
    beforeEach(async () => {
      // Insert 5 sessions in chronological order
      for (let i = 0; i < 5; i++) {
        await repository.saveSession({
          id: `session-${i}`,
          sdId: testSdId,
          startTime: 1000000 + i * 30000,
          endTime: 1025000 + i * 30000,
          wordCount: i * 100,
          sessionType: 'work',
        });
      }
    });

    it('returns sessions ordered by start_time DESC', async () => {
      const sessions = await repository.getSessions(testSdId, 10);
      expect(sessions).toHaveLength(5);
      expect(sessions[0]!.id).toBe('session-4'); // most recent first
      expect(sessions[4]!.id).toBe('session-0'); // oldest last
    });

    it('respects the limit', async () => {
      const sessions = await repository.getSessions(testSdId, 3);
      expect(sessions).toHaveLength(3);
      expect(sessions[0]!.id).toBe('session-4');
    });

    it('only returns sessions for the given sdId', async () => {
      await repository.saveSession({
        id: 'other-sd-session',
        sdId: 'other-sd',
        startTime: 2000000,
        endTime: 2025000,
        wordCount: 50,
        sessionType: 'work',
      });

      const sessions = await repository.getSessions(testSdId, 10);
      expect(sessions).toHaveLength(5);
      expect(sessions.every((s) => s.sdId === testSdId)).toBe(true);
    });

    it('returns empty array when no sessions exist', async () => {
      const sessions = await repository.getSessions('nonexistent-sd', 10);
      expect(sessions).toHaveLength(0);
    });
  });
});

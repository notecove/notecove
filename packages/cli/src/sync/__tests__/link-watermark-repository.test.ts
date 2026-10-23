/**
 * Tests for the `link_watermarks` table repository.
 *
 * `link_watermarks` tracks, per (peer instance, SD) pair, how far `notecove link` /
 * `notecove sync-agent` has gotten acknowledging activity/deletion sequences from that
 * peer, so a reconnect's handshake can resume exactly where the link left off.
 *
 * Renamed from `ssh_link_watermarks` — the table (and this repository) is
 * transport-agnostic; `local-fs` links use it identically to `ssh-frame` links.
 *
 * @see ADR/architecture/headless-disconnected-mode.md, "Watermark Persistence"
 */

import Database from 'better-sqlite3';
import { LinkWatermarkRepository } from '../link-watermark-repository';

describe('LinkWatermarkRepository', () => {
  let db: InstanceType<typeof Database>;
  let repo: LinkWatermarkRepository;

  beforeEach(() => {
    db = new Database(':memory:');
    repo = new LinkWatermarkRepository(db);
  });

  afterEach(() => {
    db.close();
  });

  describe('schema', () => {
    it('creates the link_watermarks table with the expected columns', () => {
      const columns = db
        .prepare('PRAGMA table_info(link_watermarks)')
        .all() as Array<{ name: string; pk: number }>;
      const columnNames = columns.map((c) => c.name).sort();

      expect(columnNames).toEqual(
        ['activity_seq', 'deletion_seq', 'peer_instance_id', 'sd_id', 'updated_at'].sort()
      );
    });

    it('declares (peer_instance_id, sd_id) as the composite primary key', () => {
      const columns = db
        .prepare('PRAGMA table_info(link_watermarks)')
        .all() as Array<{ name: string; pk: number }>;
      const pkColumns = columns
        .filter((c) => c.pk > 0)
        .sort((a, b) => a.pk - b.pk)
        .map((c) => c.name);

      expect(pkColumns).toEqual(['peer_instance_id', 'sd_id']);
    });

    it('is idempotent to construct against an already-initialized database', () => {
      // A second repository instance against the same connection must not throw
      // (e.g. CREATE TABLE IF NOT EXISTS, not CREATE TABLE).
      expect(() => new LinkWatermarkRepository(db)).not.toThrow();
    });
  });

  describe('getWatermark', () => {
    it('returns undefined when no watermark has been recorded for the pair', () => {
      expect(repo.getWatermark('peer-1', 'sd-1')).toBeUndefined();
    });

    it('returns undefined for a peer that exists under a different SD', () => {
      repo.upsertWatermark('peer-1', 'sd-1', { activitySeq: 5, deletionSeq: 2 });

      expect(repo.getWatermark('peer-1', 'sd-2')).toBeUndefined();
    });

    it('returns undefined for a different peer against the same SD', () => {
      repo.upsertWatermark('peer-1', 'sd-1', { activitySeq: 5, deletionSeq: 2 });

      expect(repo.getWatermark('peer-2', 'sd-1')).toBeUndefined();
    });
  });

  describe('upsertWatermark', () => {
    it('inserts a new watermark row for a previously-unseen peer+SD pair', () => {
      repo.upsertWatermark('peer-1', 'sd-1', { activitySeq: 10, deletionSeq: 3 });

      const result = repo.getWatermark('peer-1', 'sd-1');
      expect(result).toEqual(
        expect.objectContaining({
          peerInstanceId: 'peer-1',
          sdId: 'sd-1',
          activitySeq: 10,
          deletionSeq: 3,
        })
      );
      expect(typeof result?.updatedAt).toBe('number');
    });

    it('overwrites an existing row for the same peer+SD pair rather than inserting a duplicate', () => {
      repo.upsertWatermark('peer-1', 'sd-1', { activitySeq: 1, deletionSeq: 0 });
      repo.upsertWatermark('peer-1', 'sd-1', { activitySeq: 7, deletionSeq: 4 });

      const result = repo.getWatermark('peer-1', 'sd-1');
      expect(result).toEqual(
        expect.objectContaining({ activitySeq: 7, deletionSeq: 4 })
      );

      const rowCount = (
        db.prepare('SELECT COUNT(*) as count FROM link_watermarks').get() as { count: number }
      ).count;
      expect(rowCount).toBe(1);
    });

    it('advances updated_at on each upsert', () => {
      let now = 1_000_000;
      const clockedRepo = new LinkWatermarkRepository(db, () => now);

      clockedRepo.upsertWatermark('peer-1', 'sd-1', { activitySeq: 1, deletionSeq: 0 });
      const first = clockedRepo.getWatermark('peer-1', 'sd-1');

      now = 2_000_000;
      clockedRepo.upsertWatermark('peer-1', 'sd-1', { activitySeq: 2, deletionSeq: 0 });
      const second = clockedRepo.getWatermark('peer-1', 'sd-1');

      expect(first?.updatedAt).toBe(1_000_000);
      expect(second?.updatedAt).toBe(2_000_000);
    });

    it('keeps watermarks independent per peer for the same SD', () => {
      repo.upsertWatermark('peer-1', 'sd-1', { activitySeq: 10, deletionSeq: 1 });
      repo.upsertWatermark('peer-2', 'sd-1', { activitySeq: 20, deletionSeq: 2 });

      expect(repo.getWatermark('peer-1', 'sd-1')).toEqual(
        expect.objectContaining({ activitySeq: 10, deletionSeq: 1 })
      );
      expect(repo.getWatermark('peer-2', 'sd-1')).toEqual(
        expect.objectContaining({ activitySeq: 20, deletionSeq: 2 })
      );
    });

    it('keeps watermarks independent per SD for the same peer (multi-SD config)', () => {
      repo.upsertWatermark('peer-1', 'sd-1', { activitySeq: 10, deletionSeq: 1 });
      repo.upsertWatermark('peer-1', 'sd-2', { activitySeq: 99, deletionSeq: 9 });

      expect(repo.getWatermark('peer-1', 'sd-1')).toEqual(
        expect.objectContaining({ activitySeq: 10, deletionSeq: 1 })
      );
      expect(repo.getWatermark('peer-1', 'sd-2')).toEqual(
        expect.objectContaining({ activitySeq: 99, deletionSeq: 9 })
      );
    });

    it('allows activitySeq and deletionSeq to be updated independently', () => {
      repo.upsertWatermark('peer-1', 'sd-1', { activitySeq: 5, deletionSeq: 5 });
      repo.upsertWatermark('peer-1', 'sd-1', { activitySeq: 6, deletionSeq: 5 });

      expect(repo.getWatermark('peer-1', 'sd-1')).toEqual(
        expect.objectContaining({ activitySeq: 6, deletionSeq: 5 })
      );
    });
  });

  describe('getAllWatermarksForSd', () => {
    it('returns all peer watermarks for a given SD, for handshake resume on reconnect', () => {
      repo.upsertWatermark('peer-1', 'sd-1', { activitySeq: 10, deletionSeq: 1 });
      repo.upsertWatermark('peer-2', 'sd-1', { activitySeq: 20, deletionSeq: 2 });
      repo.upsertWatermark('peer-1', 'sd-2', { activitySeq: 99, deletionSeq: 9 });

      const rows = repo.getAllWatermarksForSd('sd-1');
      const byPeer = new Map(rows.map((r) => [r.peerInstanceId, r]));

      expect(rows).toHaveLength(2);
      expect(byPeer.get('peer-1')).toEqual(
        expect.objectContaining({ activitySeq: 10, deletionSeq: 1 })
      );
      expect(byPeer.get('peer-2')).toEqual(
        expect.objectContaining({ activitySeq: 20, deletionSeq: 2 })
      );
    });

    it('returns an empty array for an SD with no recorded watermarks', () => {
      expect(repo.getAllWatermarksForSd('unknown-sd')).toEqual([]);
    });
  });
});

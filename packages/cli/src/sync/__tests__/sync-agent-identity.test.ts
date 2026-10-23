import Database from 'better-sqlite3';
import { getOrCreateInstanceId } from '../sync-agent-identity';

describe('getOrCreateInstanceId', () => {
  it('generates an id on first call and persists it across calls on the same db', () => {
    const db = new Database(':memory:');
    const first = getOrCreateInstanceId(db);
    const second = getOrCreateInstanceId(db);
    expect(first).toBe(second);
    expect(first.length).toBeGreaterThan(0);
  });

  it('generates different ids for independent dbs', () => {
    const a = getOrCreateInstanceId(new Database(':memory:'));
    const b = getOrCreateInstanceId(new Database(':memory:'));
    expect(a).not.toBe(b);
  });

  it('survives reopening the same on-disk db file', async () => {
    const os = await import('node:os');
    const path = await import('node:path');
    const fs = await import('node:fs');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-identity-'));
    const dbPath = path.join(dir, 'state.sqlite');
    try {
      const first = getOrCreateInstanceId(new Database(dbPath));
      const second = getOrCreateInstanceId(new Database(dbPath));
      expect(first).toBe(second);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

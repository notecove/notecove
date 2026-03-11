import { UPDATE_ORIGINS, type UpdateOrigin } from '../update-origin';

describe('UpdateOrigin', () => {
  const expectedOrigins: UpdateOrigin[] = [
    'user',
    'load',
    'reload',
    'ipc',
    'sync',
    'remote',
    'warmup',
    'migration',
  ];

  it('UPDATE_ORIGINS contains all expected values', () => {
    for (const origin of expectedOrigins) {
      expect(UPDATE_ORIGINS).toContain(origin);
    }
  });

  it('UPDATE_ORIGINS has exactly the expected number of entries', () => {
    expect(UPDATE_ORIGINS).toHaveLength(expectedOrigins.length);
  });

  it('UPDATE_ORIGINS contains no duplicates', () => {
    const unique = new Set(UPDATE_ORIGINS);
    expect(unique.size).toBe(UPDATE_ORIGINS.length);
  });

  // Compile-time type safety: these assignments should compile without error
  it('type correctly constrains valid assignments', () => {
    const user: UpdateOrigin = 'user';
    const load: UpdateOrigin = 'load';
    const reload: UpdateOrigin = 'reload';
    const ipc: UpdateOrigin = 'ipc';
    const sync: UpdateOrigin = 'sync';
    const remote: UpdateOrigin = 'remote';
    const warmup: UpdateOrigin = 'warmup';
    const migration: UpdateOrigin = 'migration';

    // Use variables to avoid unused-variable lint errors
    expect([user, load, reload, ipc, sync, remote, warmup, migration]).toHaveLength(8);
  });
});

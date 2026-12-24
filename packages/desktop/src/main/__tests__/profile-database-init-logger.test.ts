/**
 * RED test (Task 3.2): profile-database-init must route logs through mainLogger,
 * not call console.log directly. Fails before migration, passes after.
 */

jest.mock('../database', () => ({
  BetterSqliteAdapter: jest.fn().mockImplementation(() => ({})),
  SqliteDatabase: jest.fn().mockImplementation(() => ({
    initialize: jest.fn().mockResolvedValue(undefined),
    createStorageDir: jest.fn().mockResolvedValue(undefined),
    close: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock('../sd-id-migration', () => ({
  migrateAndGetSdId: jest.fn().mockResolvedValue({ id: 'test-sd-uuid-0001' }),
}));

jest.mock('../storage/node-fs-adapter', () => ({
  NodeFileSystemAdapter: jest.fn().mockImplementation(() => ({})),
}));

jest.mock('@notecove/shared', () => ({
  SyncDirectoryStructure: jest.fn().mockImplementation(() => ({
    initialize: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock('../logger', () => ({
  mainLogger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

describe('profile-database-init logging', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('routes [ProfileInit] logs through mainLogger.info, not console.log', async () => {
    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

    try {
      const { initializeProfileDatabase } = await import('../profile-database-init.js');
      const { mainLogger } = await import('../logger.js');

      await initializeProfileDatabase('/tmp/test.db', '/tmp/test-storage');

      // Must NOT call console.log directly
      expect(consoleSpy).not.toHaveBeenCalled();

      // Must route through mainLogger
      expect(mainLogger.info).toHaveBeenCalledTimes(2);
      expect((mainLogger.info as jest.Mock).mock.calls[0][0]).toContain('[ProfileInit]');
    } finally {
      consoleSpy.mockRestore();
    }
  });
});

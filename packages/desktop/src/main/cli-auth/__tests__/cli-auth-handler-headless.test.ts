/**
 * Tests for the headless (no-dialog) CLI authorization branch of cli-auth-handler.ts.
 */

// cli-auth-handler.ts still imports `dialog` from electron for the desktop branch;
// the headless functions under test never call it, but the module-level import
// must still resolve.
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
}));

import {
  createTestDatabase,
  cleanupTestDatabase,
  type TestDatabaseContext,
} from '../../database/__tests__/test-utils';
import { getCLIAuthorization } from '../cli-auth-store';
import {
  ensureHeadlessAuthToken,
  handleHeadlessCLIAuthRequest,
  type HeadlessAuthTokenIO,
} from '../cli-auth-handler';

function makeFakeTokenFile(initialContent?: string): {
  io: HeadlessAuthTokenIO;
  writes: Array<{ path: string; content: string; mode: number }>;
} {
  let stored = initialContent;
  const writes: Array<{ path: string; content: string; mode: number }> = [];
  const io: HeadlessAuthTokenIO = {
    exists: async () => stored !== undefined,
    readFile: async () => {
      if (stored === undefined) throw new Error('ENOENT');
      return stored;
    },
    writeFile: async (path, content, mode) => {
      stored = content;
      writes.push({ path, content, mode });
    },
  };
  return { io, writes };
}

describe('ensureHeadlessAuthToken', () => {
  it('generates a new token and writes it with 0600 permissions when no file exists', async () => {
    const { io, writes } = makeFakeTokenFile(undefined);

    const token = await ensureHeadlessAuthToken('/fake/path/token', io);

    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toEqual({ path: '/fake/path/token', content: token, mode: 0o600 });
  });

  it('returns the existing token without rewriting the file when one already exists', async () => {
    const { io, writes } = makeFakeTokenFile('existing-token-value');

    const token = await ensureHeadlessAuthToken('/fake/path/token', io);

    expect(token).toBe('existing-token-value');
    expect(writes).toHaveLength(0);
  });

  it('trims trailing whitespace/newline from an existing token file', async () => {
    const { io } = makeFakeTokenFile('existing-token-value\n');

    const token = await ensureHeadlessAuthToken('/fake/path/token', io);

    expect(token).toBe('existing-token-value');
  });
});

describe('handleHeadlessCLIAuthRequest', () => {
  let ctx: TestDatabaseContext;

  beforeEach(async () => {
    ctx = await createTestDatabase();
  });

  afterEach(async () => {
    await cleanupTestDatabase(ctx);
  });

  it('approves and stores an authorization when the presented token matches', async () => {
    const result = await handleHeadlessCLIAuthRequest(
      ctx.db.getAdapter(),
      'the-shared-secret-token',
      'the-shared-secret-token',
      'PROJ1',
      '/home/user/project'
    );

    expect(result.approved).toBe(true);
    expect(result.sharedSecret).toBeDefined();

    const stored = await getCLIAuthorization(ctx.db.getAdapter(), result.sharedSecret!);
    expect(stored).not.toBeNull();
    expect(stored?.cwd).toBe('/home/user/project');
    expect(stored?.scope.projects).toEqual({ mode: 'allowlist', allowedSlugs: ['PROJ1'] });
  });

  it('denies the request when the presented token does not match', async () => {
    const result = await handleHeadlessCLIAuthRequest(
      ctx.db.getAdapter(),
      'the-shared-secret-token',
      'wrong-token',
      'PROJ1',
      '/home/user/project'
    );

    expect(result).toEqual({ approved: false });
  });

  it('denies the request when no token is presented', async () => {
    const result = await handleHeadlessCLIAuthRequest(
      ctx.db.getAdapter(),
      'the-shared-secret-token',
      undefined,
      'PROJ1',
      '/home/user/project'
    );

    expect(result).toEqual({ approved: false });
  });

  it('denies a token that differs only in length from the expected token', async () => {
    const result = await handleHeadlessCLIAuthRequest(
      ctx.db.getAdapter(),
      'the-shared-secret-token',
      'the-shared-secret-token-but-longer',
      'PROJ1',
      '/home/user/project'
    );

    expect(result).toEqual({ approved: false });
  });

  it('uses the explicit scope when provided instead of the default slug-based scope', async () => {
    const scope = {
      projects: { mode: 'all' as const, allowedSlugs: [] },
      storage: { mode: 'sd-scoped' as const },
    };

    const result = await handleHeadlessCLIAuthRequest(
      ctx.db.getAdapter(),
      'tok',
      'tok',
      'PROJ1',
      '/home/user/project',
      scope
    );

    expect(result.resolvedScope).toEqual(scope);
  });
});

import type { NotecoveConfig } from '../../config/types';

// Mock chalk to avoid ANSI codes in test output
jest.mock('chalk', () => ({
  red: (s: string) => s,
}));

// Must import after mocks
import { getProjectSlug } from '../index';

function makeConfig(overrides?: Partial<NotecoveConfig>): NotecoveConfig {
  return {
    version: 2,
    profileId: 'test-profile',
    scope: {
      projects: { mode: 'allowlist', allowedSlugs: ['TEST'] },
      storage: { mode: 'none' },
    },
    sharedSecret: 'secret123',
    projectSlugPrefix: 'TEST',
    ...overrides,
  };
}

describe('getProjectSlug', () => {
  let originalExit: typeof process.exit;
  let mockExit: jest.Mock;

  beforeEach(() => {
    originalExit = process.exit;
    mockExit = jest.fn((code?: number) => {
      throw new Error(`process.exit(${code})`);
    }) as unknown as jest.Mock;
    process.exit = mockExit as never;
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    process.exit = originalExit;
    jest.restoreAllMocks();
  });

  it('returns --project option when provided', () => {
    const config = makeConfig();
    expect(getProjectSlug(config, 'OVERRIDE')).toBe('OVERRIDE');
  });

  it('returns --project option even for multi-project auth', () => {
    const config = makeConfig({
      scope: {
        projects: { mode: 'allowlist', allowedSlugs: ['PROJ1', 'PROJ2'] },
        storage: { mode: 'none' },
      },
    });
    expect(getProjectSlug(config, 'PROJ1')).toBe('PROJ1');
  });

  it('returns projectSlugPrefix for single-project auth without --project', () => {
    const config = makeConfig();
    expect(getProjectSlug(config)).toBe('TEST');
  });

  it('exits with error for multi-project allowlist without --project', () => {
    const config = makeConfig({
      scope: {
        projects: { mode: 'allowlist', allowedSlugs: ['PROJ1', 'PROJ2'] },
        storage: { mode: 'none' },
      },
    });
    expect(() => getProjectSlug(config)).toThrow('process.exit(1)');
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('Multiple projects authorized')
    );
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('PROJ1, PROJ2'));
  });

  it('exits with error for mode "all" without --project', () => {
    const config = makeConfig({
      scope: {
        projects: { mode: 'all', allowedSlugs: [] },
        storage: { mode: 'none' },
      },
      projectSlugPrefix: '',
    });
    expect(() => getProjectSlug(config)).toThrow('process.exit(1)');
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('Multiple projects authorized')
    );
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('(all projects)'));
  });
});

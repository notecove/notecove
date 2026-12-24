/**
 * Migration CLI Tests
 */

import { parseMigrateArgs, validateMigrateOptions } from '../cli';

describe('Migration CLI Parser', () => {
  describe('parseMigrateArgs', () => {
    it('should parse --sd option with space separator', () => {
      const options = parseMigrateArgs(['--sd', '/path/to/sd']);
      expect(options.sdPath).toBe('/path/to/sd');
    });

    it('should parse --sd option with equals separator', () => {
      const options = parseMigrateArgs(['--sd=/path/to/sd']);
      expect(options.sdPath).toBe('/path/to/sd');
    });

    it('should parse --profile option with space separator', () => {
      const options = parseMigrateArgs(['--profile', 'my-profile']);
      expect(options.profileId).toBe('my-profile');
    });

    it('should parse --profile option with equals separator', () => {
      const options = parseMigrateArgs(['--profile=my-profile']);
      expect(options.profileId).toBe('my-profile');
    });

    it('should parse --dry-run flag', () => {
      const options = parseMigrateArgs(['--dry-run']);
      expect(options.dryRun).toBe(true);
    });

    it('should parse --verbose flag', () => {
      const options = parseMigrateArgs(['--verbose']);
      expect(options.verbose).toBe(true);
    });

    it('should parse -v flag', () => {
      const options = parseMigrateArgs(['-v']);
      expect(options.verbose).toBe(true);
    });

    it('should parse --resume flag', () => {
      const options = parseMigrateArgs(['--resume']);
      expect(options.resume).toBe(true);
    });

    it('should parse --yes flag', () => {
      const options = parseMigrateArgs(['--yes']);
      expect(options.yes).toBe(true);
    });

    it('should parse -y flag', () => {
      const options = parseMigrateArgs(['-y']);
      expect(options.yes).toBe(true);
    });

    it('should parse multiple options', () => {
      const options = parseMigrateArgs([
        '--sd',
        '/path/to/sd',
        '--profile',
        'my-profile',
        '--dry-run',
        '-v',
        '-y',
      ]);
      expect(options.sdPath).toBe('/path/to/sd');
      expect(options.profileId).toBe('my-profile');
      expect(options.dryRun).toBe(true);
      expect(options.verbose).toBe(true);
      expect(options.yes).toBe(true);
    });

    it('should have default values', () => {
      const options = parseMigrateArgs([]);
      expect(options.sdPath).toBe('');
      expect(options.profileId).toBeNull();
      expect(options.dryRun).toBe(false);
      expect(options.verbose).toBe(false);
      expect(options.resume).toBe(false);
      expect(options.yes).toBe(false);
    });
  });

  describe('validateMigrateOptions', () => {
    it('should return error for missing --sd', () => {
      const errors = validateMigrateOptions({
        sdPath: '',
        profileId: null,
        dryRun: false,
        verbose: false,
        resume: false,
        yes: false,
      });
      expect(errors).toContain('Missing required option: --sd <path>');
    });

    it('should return no errors for valid options', () => {
      const errors = validateMigrateOptions({
        sdPath: '/path/to/sd',
        profileId: null,
        dryRun: false,
        verbose: false,
        resume: false,
        yes: false,
      });
      expect(errors).toHaveLength(0);
    });
  });
});

import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';
import * as os from 'os';

/**
 * Integration tests for CLI debug tools
 *
 * Tests:
 * - dump-activity.ts with new and legacy formats, malformed entries
 * - dump-deletion.ts with vector clocks and conflicts
 * - validate-storage.ts with broken directory structure
 * - validate-media.ts with orphaned files and metadata issues
 */

describe('Debug Tools', () => {
  let testDir: string;

  beforeEach(() => {
    // Create temporary test directory
    testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notecove-debug-test-'));
  });

  afterEach(() => {
    // Clean up test directory
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  function execTool(
    toolName: string,
    args: string[]
  ): { stdout: string; stderr: string; exitCode: number } {
    const toolPath = path.join(__dirname, '..', `${toolName}.ts`);
    const cmd = `npx ts-node ${toolPath} ${args.join(' ')}`;

    try {
      const stdout = execSync(cmd, { encoding: 'utf-8', cwd: testDir });
      return { stdout, stderr: '', exitCode: 0 };
    } catch (error: any) {
      return {
        stdout: error.stdout?.toString() || '',
        stderr: error.stderr?.toString() || '',
        exitCode: error.status || 1,
      };
    }
  }

  describe('dump-activity.ts', () => {
    it('should parse new format activity logs', () => {
      const activityDir = path.join(testDir, 'activity');
      fs.mkdirSync(activityDir, { recursive: true });

      const logContent = [
        'note|abc123|0',
        'task|xyz789|1',
        'folder|folder1|0',
        'media-note|abc123|1',
      ].join('\n');

      fs.writeFileSync(path.join(activityDir, 'instance-1.log'), logContent);

      const result = execTool('dump-activity', ['--json', activityDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.summary.totalEntries).toBe(4);
      expect(output.summary.validEntries).toBe(4);
      expect(output.summary.itemTypeCounts.note).toBe(1);
      expect(output.summary.itemTypeCounts.task).toBe(1);
      expect(output.summary.itemTypeCounts.folder).toBe(1);
      expect(output.summary.itemTypeCounts['media-note']).toBe(1);
    });

    it('should parse legacy format activity logs', () => {
      const activityDir = path.join(testDir, 'activity');
      fs.mkdirSync(activityDir, { recursive: true });

      const logContent = [
        'note123|instance-a_0',
        'note456|instance-a_1',
        'note789|instance-b_0',
      ].join('\n');

      fs.writeFileSync(path.join(activityDir, 'instance-a.log'), logContent);

      const result = execTool('dump-activity', ['--json', activityDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.summary.totalEntries).toBe(3);
      expect(output.summary.validEntries).toBe(3);
      expect(output.summary.legacyEntries).toBe(3);
    });

    it('should detect malformed activity entries with --validate', () => {
      const activityDir = path.join(testDir, 'activity');
      fs.mkdirSync(activityDir, { recursive: true });

      const logContent = [
        'note|abc123|0', // Valid
        'invalid|format', // Invalid: 2 parts instead of 3
        'bad|type|xyz|5', // Invalid: 4 parts
        'task||0', // Invalid: empty itemId
        'note|xyz|not-a-number', // Invalid: sequence not a number
      ].join('\n');

      fs.writeFileSync(path.join(activityDir, 'instance-1.log'), logContent);

      const result = execTool('dump-activity', ['--json', '--validate', activityDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.summary.validEntries).toBe(1);
      expect(output.summary.invalidEntries).toBe(4);
    });

    it('should show deduplication analysis with --dedup', () => {
      const activityDir = path.join(testDir, 'activity');
      fs.mkdirSync(activityDir, { recursive: true });

      const logContent = [
        'note|abc123|0',
        'note|abc123|1', // Duplicate item (different sequence)
        'note|abc123|2', // Duplicate item
        'task|xyz789|0',
        'task|xyz789|1', // Duplicate item
      ].join('\n');

      fs.writeFileSync(path.join(activityDir, 'instance-1.log'), logContent);

      const result = execTool('dump-activity', ['--json', '--dedup', activityDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.deduplication.totalUnique).toBe(2);
      expect(output.deduplication.totalDuplicates).toBe(3); // 3 duplicate entries (abc123 has 2 extra, xyz789 has 1 extra)
    });
  });

  describe('dump-deletion.ts', () => {
    it('should parse deletion log with vector clocks', () => {
      const deletionDir = path.join(testDir, 'deletion');
      fs.mkdirSync(deletionDir, { recursive: true });

      const deletions = [
        {
          itemType: 'note',
          itemId: 'abc123',
          timestamp: Date.now(),
          vectorClock: { 'instance-1': 5, 'instance-2': 3 },
        },
        {
          itemType: 'task',
          itemId: 'xyz789',
          timestamp: Date.now(),
          vectorClock: { 'instance-1': 6 },
        },
      ];

      const logContent = deletions.map((d) => JSON.stringify(d)).join('\n');
      fs.writeFileSync(path.join(deletionDir, 'deletions.jsonl'), logContent);

      const result = execTool('dump-deletion', ['--json', deletionDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.summary.totalEntries).toBe(2);
      expect(output.summary.validEntries).toBe(2);
      expect(output.summary.itemTypeCounts.note).toBe(1);
      expect(output.summary.itemTypeCounts.task).toBe(1);
      expect(output.summary.allInstances).toContain('instance-1');
      expect(output.summary.allInstances).toContain('instance-2');
    });

    it('should validate deletion log format with --validate', () => {
      const deletionDir = path.join(testDir, 'deletion');
      fs.mkdirSync(deletionDir, { recursive: true });

      const logContent = [
        JSON.stringify({
          itemType: 'note',
          itemId: 'abc123',
          timestamp: Date.now(),
          vectorClock: { 'instance-1': 5 },
        }),
        JSON.stringify({
          itemType: 'invalid-type', // Invalid item type
          itemId: 'xyz',
          timestamp: Date.now(),
          vectorClock: {},
        }),
        JSON.stringify({
          itemType: 'task',
          itemId: '', // Invalid: empty ID
          timestamp: Date.now(),
          vectorClock: { 'instance-1': 1 },
        }),
        'not valid json', // Invalid JSON
      ].join('\n');

      fs.writeFileSync(path.join(deletionDir, 'deletions.jsonl'), logContent);

      const result = execTool('dump-deletion', ['--json', '--validate', deletionDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.summary.validEntries).toBe(1);
      expect(output.summary.invalidEntries).toBe(3);
    });

    it('should detect conflicts with --conflicts', () => {
      const deletionDir = path.join(testDir, 'deletion');
      fs.mkdirSync(deletionDir, { recursive: true });

      const now = Date.now();
      const deletions = [
        {
          itemType: 'note',
          itemId: 'abc123',
          timestamp: now,
          vectorClock: { 'instance-1': 5 },
        },
        {
          itemType: 'note',
          itemId: 'abc123', // Duplicate deletion
          timestamp: now + 1000,
          vectorClock: { 'instance-2': 3 },
        },
        {
          itemType: 'note',
          itemId: 'abc123', // Triple deletion
          timestamp: now + 2000,
          vectorClock: { 'instance-1': 7 },
        },
      ];

      const logContent = deletions.map((d) => JSON.stringify(d)).join('\n');
      fs.writeFileSync(path.join(deletionDir, 'deletions.jsonl'), logContent);

      const result = execTool('dump-deletion', ['--json', '--conflicts', deletionDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.conflicts).toBeDefined();
      expect(output.conflicts.length).toBe(1);
      expect(output.conflicts[0].itemId).toBe('abc123');
      expect(output.conflicts[0].occurrences).toBe(3);
    });
  });

  describe('validate-storage.ts', () => {
    it('should validate correct storage structure', () => {
      const sdDir = path.join(testDir, 'sd');
      const noteId = '01234567890abcdefghjkmnpqr'; // 26 char valid Base32 ID (Crockford alphabet)
      const shard1 = noteId[0];
      const shard2 = noteId[1];

      // Create correct structure
      const notePath = path.join(sdDir, 'notes', shard1, shard2, noteId);
      fs.mkdirSync(path.join(notePath, 'logs'), { recursive: true });
      fs.mkdirSync(path.join(notePath, 'snapshots'), { recursive: true });

      const result = execTool('validate-storage', ['--json', sdDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);

      // Debug: log issues if any
      if (output.summary.totalIssues > 0) {
        console.log('Unexpected issues found:', JSON.stringify(output.issues, null, 2));
      }

      expect(output.summary.totalIssues).toBe(0);
      expect(output.details.shardingErrors).toBe(0);
      expect(output.details.structureViolations).toBe(0);
    });

    it('should detect sharding errors', () => {
      const sdDir = path.join(testDir, 'sd');
      const noteId = '01234567890abcdefghjkmnpqr'; // 26 char valid Base32 ID
      const correctShard1 = noteId[0];
      const correctShard2 = noteId[1];

      // Create note in WRONG shard directory
      const wrongPath = path.join(sdDir, 'notes', 'x', 'y', noteId);
      fs.mkdirSync(path.join(wrongPath, 'logs'), { recursive: true });
      fs.mkdirSync(path.join(wrongPath, 'snapshots'), { recursive: true });

      const result = execTool('validate-storage', ['--json', sdDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.details.shardingErrors).toBeGreaterThan(0);

      const shardingIssue = output.issues.find((i: any) => i.type === 'sharding');
      expect(shardingIssue).toBeDefined();
      expect(shardingIssue.message).toContain('wrong shard');
    });

    it('should detect invalid Base32 IDs', () => {
      const sdDir = path.join(testDir, 'sd');

      // Create note with invalid ID (contains 'i' and 'l' which are not in Crockford alphabet)
      const invalidId = 'invalid-id-with-dashes!!';
      const notePath = path.join(sdDir, 'notes', 'i', 'n', invalidId);
      fs.mkdirSync(path.join(notePath, 'logs'), { recursive: true });

      const result = execTool('validate-storage', ['--json', sdDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.details.invalidIds).toBeGreaterThan(0);
    });

    it('should detect missing required directories', () => {
      const sdDir = path.join(testDir, 'sd');
      const noteId = '01234567890abcdefghjkmnpqr'; // 26 char valid Base32 ID
      const shard1 = noteId[0];
      const shard2 = noteId[1];

      // Create note directory but missing logs/ and snapshots/
      const notePath = path.join(sdDir, 'notes', shard1, shard2, noteId);
      fs.mkdirSync(notePath, { recursive: true });

      const result = execTool('validate-storage', ['--json', sdDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.details.structureViolations).toBeGreaterThan(0);

      const structureIssues = output.issues.filter((i: any) => i.type === 'structure');
      expect(structureIssues.some((i: any) => i.message.includes('logs'))).toBe(true);
      expect(structureIssues.some((i: any) => i.message.includes('snapshots'))).toBe(true);
    });

    it('should detect missing attachment metadata files', () => {
      const sdDir = path.join(testDir, 'sd');
      const noteId = '01234567890abcdefghjkmnpqr'; // 26 char valid Base32 ID
      const shard1 = noteId[0];
      const shard2 = noteId[1];

      // Create note with attachments but missing metadata
      const notePath = path.join(sdDir, 'notes', shard1, shard2, noteId);
      const attachmentsPath = path.join(notePath, 'attachments');
      fs.mkdirSync(path.join(notePath, 'logs'), { recursive: true });
      fs.mkdirSync(path.join(notePath, 'snapshots'), { recursive: true });
      fs.mkdirSync(attachmentsPath, { recursive: true });

      // Create media file without metadata
      fs.writeFileSync(path.join(attachmentsPath, '0.png'), 'fake image data');

      const result = execTool('validate-storage', ['--json', sdDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.details.missingMetadata).toBeGreaterThan(0);
    });
  });

  describe('validate-media.ts', () => {
    it('should validate media files with correct metadata', () => {
      const sdDir = path.join(testDir, 'sd');
      const noteId = '01234567890abcdefghjkmnpqr'; // 26 char valid Base32 ID
      const shard1 = noteId[0];
      const shard2 = noteId[1];

      // Create note with correct media and metadata
      const notePath = path.join(sdDir, 'notes', shard1, shard2, noteId);
      const attachmentsPath = path.join(notePath, 'attachments');
      fs.mkdirSync(attachmentsPath, { recursive: true });

      const mediaData = Buffer.from('fake image data');
      fs.writeFileSync(path.join(attachmentsPath, '0.png'), mediaData);

      const metadata = {
        filename: 'test.png',
        mimeType: 'image/png',
        size: mediaData.length,
        created: Date.now(),
      };
      fs.writeFileSync(path.join(attachmentsPath, '0.meta.json'), JSON.stringify(metadata));

      const result = execTool('validate-media', ['--json', '--current', sdDir]);

      // If tool failed, log error for debugging
      if (result.exitCode !== 0) {
        console.error('Tool stderr:', result.stderr);
        console.error('Tool stdout:', result.stdout);
      }

      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.totalMediaFiles).toBe(1);
      expect(output.validFiles).toBe(1);
      expect(output.filesWithIssues).toBe(0);
    });

    it('should detect size mismatch between file and metadata', () => {
      const sdDir = path.join(testDir, 'sd');
      const noteId = '01234567890abcdefghjkmnpqr'; // 26 char valid Base32 ID
      const shard1 = noteId[0];
      const shard2 = noteId[1];

      const notePath = path.join(sdDir, 'notes', shard1, shard2, noteId);
      const attachmentsPath = path.join(notePath, 'attachments');
      fs.mkdirSync(attachmentsPath, { recursive: true });

      const mediaData = Buffer.from('fake image data');
      fs.writeFileSync(path.join(attachmentsPath, '0.png'), mediaData);

      // Metadata with wrong size
      const metadata = {
        filename: 'test.png',
        mimeType: 'image/png',
        size: 999999, // Wrong size
        created: Date.now(),
      };
      fs.writeFileSync(path.join(attachmentsPath, '0.meta.json'), JSON.stringify(metadata));

      const result = execTool('validate-media', ['--json', '--current', sdDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.filesWithIssues).toBe(1);
      expect(output.summary.sizeMismatch).toBe(1);
    });

    it('should detect MIME type mismatch', () => {
      const sdDir = path.join(testDir, 'sd');
      const noteId = '01234567890abcdefghjkmnpqr'; // 26 char valid Base32 ID
      const shard1 = noteId[0];
      const shard2 = noteId[1];

      const notePath = path.join(sdDir, 'notes', shard1, shard2, noteId);
      const attachmentsPath = path.join(notePath, 'attachments');
      fs.mkdirSync(attachmentsPath, { recursive: true });

      const mediaData = Buffer.from('fake image data');
      fs.writeFileSync(path.join(attachmentsPath, '0.png'), mediaData);

      // Metadata with wrong MIME type
      const metadata = {
        filename: 'test.png',
        mimeType: 'video/mp4', // Wrong MIME type for .png
        size: mediaData.length,
        created: Date.now(),
      };
      fs.writeFileSync(path.join(attachmentsPath, '0.meta.json'), JSON.stringify(metadata));

      const result = execTool('validate-media', ['--json', '--current', sdDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.filesWithIssues).toBe(1);
      expect(output.summary.mimeTypeMismatch).toBe(1);
    });

    it('should detect orphaned metadata files', () => {
      const sdDir = path.join(testDir, 'sd');
      const noteId = '01234567890abcdefghjkmnpqr'; // 26 char valid Base32 ID
      const shard1 = noteId[0];
      const shard2 = noteId[1];

      const notePath = path.join(sdDir, 'notes', shard1, shard2, noteId);
      const attachmentsPath = path.join(notePath, 'attachments');
      fs.mkdirSync(attachmentsPath, { recursive: true });

      // Create metadata without corresponding media file
      const metadata = {
        filename: 'test.png',
        mimeType: 'image/png',
        size: 100,
        created: Date.now(),
      };
      fs.writeFileSync(path.join(attachmentsPath, '0.meta.json'), JSON.stringify(metadata));

      const result = execTool('validate-media', ['--json', '--current', sdDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.filesWithIssues).toBe(1);
      expect(output.summary.missingMediaFile).toBe(1);
    });

    it('should detect missing metadata files', () => {
      const sdDir = path.join(testDir, 'sd');
      const noteId = '01234567890abcdefghjkmnpqr'; // 26 char valid Base32 ID
      const shard1 = noteId[0];
      const shard2 = noteId[1];

      const notePath = path.join(sdDir, 'notes', shard1, shard2, noteId);
      const attachmentsPath = path.join(notePath, 'attachments');
      fs.mkdirSync(attachmentsPath, { recursive: true });

      // Create media file without metadata
      fs.writeFileSync(path.join(attachmentsPath, '0.png'), 'fake image data');

      const result = execTool('validate-media', ['--json', '--current', sdDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.filesWithIssues).toBe(1);
      expect(output.summary.missingMetadata).toBe(1);
    });

    it('should report migration status (legacy vs current)', () => {
      const sdDir = path.join(testDir, 'sd');
      const noteId = '01234567890abcdefghjkmnpqr'; // 26 char valid Base32 ID
      const shard1 = noteId[0];
      const shard2 = noteId[1];

      // Create media in current location
      const currentPath = path.join(sdDir, 'notes', shard1, shard2, noteId, 'attachments');
      fs.mkdirSync(currentPath, { recursive: true });
      fs.writeFileSync(path.join(currentPath, '0.png'), 'data');
      fs.writeFileSync(
        path.join(currentPath, '0.meta.json'),
        JSON.stringify({
          filename: 'test.png',
          mimeType: 'image/png',
          size: 4,
          created: Date.now(),
        })
      );

      // Create media in legacy location
      const legacyPath = path.join(sdDir, 'media', 'notes', shard1, shard2, noteId);
      fs.mkdirSync(legacyPath, { recursive: true });
      fs.writeFileSync(path.join(legacyPath, '1.jpg'), 'data');
      fs.writeFileSync(
        path.join(legacyPath, '1.meta.json'),
        JSON.stringify({
          filename: 'old.jpg',
          mimeType: 'image/jpeg',
          size: 4,
          created: Date.now(),
        })
      );

      const result = execTool('validate-media', ['--json', sdDir]);
      expect(result.exitCode).toBe(0);

      const output = JSON.parse(result.stdout);
      expect(output.totalMediaFiles).toBe(2);
      expect(output.locationBreakdown.current).toBe(1);
      expect(output.locationBreakdown.legacy).toBe(1);
    });
  });
});

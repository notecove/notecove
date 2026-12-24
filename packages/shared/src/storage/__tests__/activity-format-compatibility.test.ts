/**
 * Cross-Platform Activity Log Format Compatibility Tests
 *
 * These tests verify that the activity log format can be parsed identically
 * across different platforms (Desktop TypeScript and iOS Swift).
 *
 * Test fixtures are shared in test-fixtures/activity-logs/ and expected
 * output is defined in expected-output.json.
 *
 * Both platforms must produce identical output when parsing the same fixtures.
 */

import * as fs from 'fs';
import * as path from 'path';

interface ActivityEntry {
  itemType: string;
  itemId: string;
  sequenceNumber: number;
  attachmentId?: string;
}

const mediaItemTypes = ['media-note', 'media-task'];

/**
 * Parse activity log line in new format: itemtype|itemid|sequenceno
 * For media entries, third field can be an attachmentId (string) instead of sequence number
 */
function parseActivityLine(line: string): ActivityEntry | null {
  const trimmed = line.trim();

  if (trimmed.length === 0) {
    return null;
  }

  const parts = trimmed.split('|');

  if (parts.length !== 3) {
    return null;
  }

  const [itemType, itemId, thirdField] = parts;

  // Reject empty fields
  if (itemType.length === 0 || itemId.length === 0 || thirdField.length === 0) {
    return null;
  }

  // For media entries, third field is attachmentId (string) or legacy sequence number
  if (mediaItemTypes.includes(itemType)) {
    const asNumber = parseInt(thirdField, 10);
    if (!isNaN(asNumber) && String(asNumber) === thirdField) {
      // Legacy format: integer sequence number
      return { itemType, itemId, sequenceNumber: asNumber };
    }
    // New format: string attachment ID
    return { itemType, itemId, sequenceNumber: 0, attachmentId: thirdField };
  }

  const sequenceNumber = parseInt(thirdField, 10);

  if (isNaN(sequenceNumber)) {
    return null;
  }

  return {
    itemType,
    itemId,
    sequenceNumber,
  };
}

/**
 * Parse entire activity log file
 */
function parseActivityLog(content: string): ActivityEntry[] {
  const lines = content.split('\n').filter((l) => l.trim().length > 0);
  const entries: ActivityEntry[] = [];

  for (const line of lines) {
    const entry = parseActivityLine(line);
    if (entry) {
      entries.push(entry);
    }
  }

  return entries;
}

describe('Activity Log Format Compatibility', () => {
  const fixturesDir = path.join(__dirname, '../../../test-fixtures/activity-logs');
  let expectedOutput: Record<string, ActivityEntry[]>;

  beforeAll(() => {
    // Load expected output
    const expectedPath = path.join(fixturesDir, 'expected-output.json');
    const expectedJson = fs.readFileSync(expectedPath, 'utf-8');
    expectedOutput = JSON.parse(expectedJson) as Record<string, ActivityEntry[]>;
  });

  it('should parse basic-note.log correctly', () => {
    const fixturePath = path.join(fixturesDir, 'basic-note.fixture');
    const content = fs.readFileSync(fixturePath, 'utf-8');
    const parsed = parseActivityLog(content);

    expect(parsed).toEqual(expectedOutput['basic-note.log']);
  });

  it('should parse mixed-items.log correctly', () => {
    const fixturePath = path.join(fixturesDir, 'mixed-items.fixture');
    const content = fs.readFileSync(fixturePath, 'utf-8');
    const parsed = parseActivityLog(content);

    expect(parsed).toEqual(expectedOutput['mixed-items.log']);
  });

  it('should parse edge-cases.log correctly', () => {
    const fixturePath = path.join(fixturesDir, 'edge-cases.fixture');
    const content = fs.readFileSync(fixturePath, 'utf-8');
    const parsed = parseActivityLog(content);

    expect(parsed).toEqual(expectedOutput['edge-cases.log']);
  });

  it('should parse media-items.log correctly (attachmentId and legacy formats)', () => {
    const fixturePath = path.join(fixturesDir, 'media-items.fixture');
    const content = fs.readFileSync(fixturePath, 'utf-8');
    const parsed = parseActivityLog(content);

    expect(parsed).toEqual(expectedOutput['media-items.log']);
  });

  it('should handle all item types', () => {
    const validItemTypes = ['note', 'task', 'folder', 'project', 'media-note', 'media-task'];

    for (const itemType of validItemTypes) {
      const line = `${itemType}|test-id|123`;
      const parsed = parseActivityLine(line);

      expect(parsed).not.toBeNull();
      expect(parsed?.itemType).toBe(itemType);
      expect(parsed?.itemId).toBe('test-id');
      expect(parsed?.sequenceNumber).toBe(123);
    }
  });

  it('should handle singleton items with id "0"', () => {
    const folderLine = 'folder|0|100';
    const projectLine = 'project|0|50';

    const folderParsed = parseActivityLine(folderLine);
    const projectParsed = parseActivityLine(projectLine);

    expect(folderParsed).toEqual({
      itemType: 'folder',
      itemId: '0',
      sequenceNumber: 100,
    });

    expect(projectParsed).toEqual({
      itemType: 'project',
      itemId: '0',
      sequenceNumber: 50,
    });
  });

  it('should handle media item types with legacy integer sequence (backward compat)', () => {
    const mediaNoteLine = 'media-note|note-123|2';
    const mediaTaskLine = 'media-task|task-456|0';

    const mediaNoteParsed = parseActivityLine(mediaNoteLine);
    const mediaTaskParsed = parseActivityLine(mediaTaskLine);

    expect(mediaNoteParsed).toEqual({
      itemType: 'media-note',
      itemId: 'note-123',
      sequenceNumber: 2,
    });

    expect(mediaTaskParsed).toEqual({
      itemType: 'media-task',
      itemId: 'task-456',
      sequenceNumber: 0,
    });
  });

  it('should handle media item types with string attachmentId (new format per ADR)', () => {
    const mediaNoteLine = 'media-note|note-123|abc123def456ghi789';
    const mediaTaskLine = 'media-task|task-456|01j3k5m7n9p1q3r5s7t9v1w3x5';

    const mediaNoteParsed = parseActivityLine(mediaNoteLine);
    const mediaTaskParsed = parseActivityLine(mediaTaskLine);

    expect(mediaNoteParsed).toEqual({
      itemType: 'media-note',
      itemId: 'note-123',
      sequenceNumber: 0,
      attachmentId: 'abc123def456ghi789',
    });

    expect(mediaTaskParsed).toEqual({
      itemType: 'media-task',
      itemId: 'task-456',
      sequenceNumber: 0,
      attachmentId: '01j3k5m7n9p1q3r5s7t9v1w3x5',
    });
  });

  it('should reject malformed lines', () => {
    const malformedLines = [
      '', // Empty
      'note', // Missing fields
      'note|id', // Missing sequence
      'note|id|abc', // Non-numeric sequence
      'note|id|123|extra', // Too many fields
      '|id|123', // Missing item type
      'note||123', // Missing item id
    ];

    for (const line of malformedLines) {
      const parsed = parseActivityLine(line);
      expect(parsed).toBeNull();
    }
  });

  it('should handle large sequence numbers', () => {
    const line = 'note|test-id|999999999';
    const parsed = parseActivityLine(line);

    expect(parsed).toEqual({
      itemType: 'note',
      itemId: 'test-id',
      sequenceNumber: 999999999,
    });
  });

  it('should handle sequence number 0', () => {
    const line = 'media-note|note-id|0';
    const parsed = parseActivityLine(line);

    expect(parsed).toEqual({
      itemType: 'media-note',
      itemId: 'note-id',
      sequenceNumber: 0,
    });
  });
});

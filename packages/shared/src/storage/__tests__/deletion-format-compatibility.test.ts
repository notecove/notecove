/**
 * Cross-Platform Deletion Log Format Compatibility Tests
 *
 * These tests verify that the deletion log format can be parsed identically
 * across different platforms (Desktop TypeScript and iOS Swift).
 *
 * Test fixtures are shared in test-fixtures/deletion-logs/ and expected
 * output is defined in expected-output.json.
 *
 * Both platforms must produce identical output when parsing the same fixtures.
 */

import * as fs from 'fs';
import * as path from 'path';
import { deserializeVectorClock, type VectorClock } from '../../utils/vector-clock.js';

interface DeletionEntry {
  itemType: string;
  itemId: string;
  timestamp: number;
  vectorClock: VectorClock;
}

/**
 * Parse deletion log line in new format: itemtype|itemid|timestamp|vectorclock
 */
function parseDeletionLine(line: string): DeletionEntry | null {
  const trimmed = line.trim();

  if (trimmed.length === 0) {
    return null;
  }

  const parts = trimmed.split('|');

  if (parts.length !== 4) {
    return null;
  }

  const [itemType, itemId, timestampStr, vcJson] = parts;

  // Reject empty fields
  if (
    itemType.length === 0 ||
    itemId.length === 0 ||
    timestampStr.length === 0 ||
    vcJson.length === 0
  ) {
    return null;
  }

  const timestamp = parseInt(timestampStr, 10);

  if (isNaN(timestamp)) {
    return null;
  }

  // Parse vector clock JSON
  const vectorClock = deserializeVectorClock(vcJson);

  // Deserialize returns {} for invalid JSON, so we need to check if the JSON was valid
  // by checking if vcJson is actually "{}" or if it's invalid
  if (Object.keys(vectorClock).length === 0 && vcJson !== '{}') {
    // Only return null if vcJson is not "{}" but deserializeVectorClock returned {}
    // This means the JSON was invalid
    return null;
  }

  return {
    itemType,
    itemId,
    timestamp,
    vectorClock,
  };
}

/**
 * Parse entire deletion log file
 */
function parseDeletionLog(content: string): DeletionEntry[] {
  const lines = content.split('\n').filter((l) => l.trim().length > 0);
  const entries: DeletionEntry[] = [];

  for (const line of lines) {
    const entry = parseDeletionLine(line);
    if (entry) {
      entries.push(entry);
    }
  }

  return entries;
}

describe('Deletion Log Format Compatibility', () => {
  const fixturesDir = path.join(__dirname, '../../../test-fixtures/deletion-logs');
  let expectedOutput: Record<string, DeletionEntry[]>;

  beforeAll(() => {
    // Load expected output
    const expectedPath = path.join(fixturesDir, 'expected-output.json');
    const expectedJson = fs.readFileSync(expectedPath, 'utf-8');
    expectedOutput = JSON.parse(expectedJson) as Record<string, DeletionEntry[]>;
  });

  it('should parse basic-note.log correctly', () => {
    const fixturePath = path.join(fixturesDir, 'basic-note.fixture');
    const content = fs.readFileSync(fixturePath, 'utf-8');
    const parsed = parseDeletionLog(content);

    expect(parsed).toEqual(expectedOutput['basic-note.log']);
  });

  it('should parse mixed-items.log correctly', () => {
    const fixturePath = path.join(fixturesDir, 'mixed-items.fixture');
    const content = fs.readFileSync(fixturePath, 'utf-8');
    const parsed = parseDeletionLog(content);

    expect(parsed).toEqual(expectedOutput['mixed-items.log']);
  });

  it('should parse edge-cases.log correctly', () => {
    const fixturePath = path.join(fixturesDir, 'edge-cases.fixture');
    const content = fs.readFileSync(fixturePath, 'utf-8');
    const parsed = parseDeletionLog(content);

    expect(parsed).toEqual(expectedOutput['edge-cases.log']);
  });

  it('should handle all item types', () => {
    const validItemTypes = ['note', 'task', 'folder', 'project'];

    for (const itemType of validItemTypes) {
      const line = `${itemType}|test-id|1234567890|{"desktop-1":42}`;
      const parsed = parseDeletionLine(line);

      expect(parsed).not.toBeNull();
      expect(parsed?.itemType).toBe(itemType);
      expect(parsed?.itemId).toBe('test-id');
      expect(parsed?.timestamp).toBe(1234567890);
      expect(parsed?.vectorClock).toEqual({ 'desktop-1': 42 });
    }
  });

  it('should handle singleton items with id "0"', () => {
    const folderLine = 'folder|0|1700000000000|{"desktop-1":100}';
    const projectLine = 'project|0|1700000000000|{"ios-1":50}';

    const folderParsed = parseDeletionLine(folderLine);
    const projectParsed = parseDeletionLine(projectLine);

    expect(folderParsed).toEqual({
      itemType: 'folder',
      itemId: '0',
      timestamp: 1700000000000,
      vectorClock: { 'desktop-1': 100 },
    });

    expect(projectParsed).toEqual({
      itemType: 'project',
      itemId: '0',
      timestamp: 1700000000000,
      vectorClock: { 'ios-1': 50 },
    });
  });

  it('should handle empty vector clock', () => {
    const line = 'note|note-123|1700000000000|{}';
    const parsed = parseDeletionLine(line);

    expect(parsed).toEqual({
      itemType: 'note',
      itemId: 'note-123',
      timestamp: 1700000000000,
      vectorClock: {},
    });
  });

  it('should handle vector clock with multiple instances', () => {
    const line = 'note|note-123|1700000000000|{"desktop-1":42,"ios-1":17,"web-1":99,"desktop-2":5}';
    const parsed = parseDeletionLine(line);

    expect(parsed).toEqual({
      itemType: 'note',
      itemId: 'note-123',
      timestamp: 1700000000000,
      vectorClock: {
        'desktop-1': 42,
        'ios-1': 17,
        'web-1': 99,
        'desktop-2': 5,
      },
    });
  });

  it('should reject malformed lines', () => {
    const malformedLines = [
      '', // Empty
      'note', // Missing fields
      'note|id', // Missing timestamp and vector clock
      'note|id|123', // Missing vector clock
      'note|id|abc|{}', // Non-numeric timestamp
      'note|id|123|extra|field', // Too many fields
      '|id|123|{}', // Missing item type
      'note||123|{}', // Missing item id
      'note|id||{}', // Missing timestamp
      'note|id|123|', // Missing vector clock
      'note|id|123|invalid-json', // Invalid vector clock JSON
      'note|id|123|{"desktop":invalid}', // Invalid vector clock JSON
      'note|id|123|{"desktop":"not-a-number"}', // Vector clock with non-number value
    ];

    for (const line of malformedLines) {
      const parsed = parseDeletionLine(line);
      expect(parsed).toBeNull();
    }
  });

  it('should handle large timestamps', () => {
    const line = 'note|test-id|9999999999999|{"desktop-1":1}';
    const parsed = parseDeletionLine(line);

    expect(parsed).toEqual({
      itemType: 'note',
      itemId: 'test-id',
      timestamp: 9999999999999,
      vectorClock: { 'desktop-1': 1 },
    });
  });

  it('should handle timestamp 0', () => {
    const line = 'note|note-id|0|{"desktop-1":1}';
    const parsed = parseDeletionLine(line);

    expect(parsed).toEqual({
      itemType: 'note',
      itemId: 'note-id',
      timestamp: 0,
      vectorClock: { 'desktop-1': 1 },
    });
  });

  it('should handle vector clock with sequence 0', () => {
    const line = 'folder|0|1700000000000|{"desktop-1":0}';
    const parsed = parseDeletionLine(line);

    expect(parsed).toEqual({
      itemType: 'folder',
      itemId: '0',
      timestamp: 1700000000000,
      vectorClock: { 'desktop-1': 0 },
    });
  });
});

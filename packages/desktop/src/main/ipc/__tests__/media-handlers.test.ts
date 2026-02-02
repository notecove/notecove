/**
 * Media IPC Handlers Tests
 *
 * Tests for new ordinal-based media storage operations via IPC handlers.
 * @see plans/separate-task-storage/PLAN.md Phase 12
 */

// Mock ipcMain before importing handlers
jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
  dialog: {
    showOpenDialog: jest.fn(),
  },
}));

// Mock fs/promises
jest.mock('fs/promises', () => ({
  readFile: jest.fn(),
  writeFile: jest.fn(),
  mkdir: jest.fn(),
  readdir: jest.fn(),
  stat: jest.fn(),
  unlink: jest.fn(),
  rm: jest.fn(),
  access: jest.fn(),
}));

import { ipcMain } from 'electron';
import { parseMediaRef, createMediaRef } from '../handlers/media-handlers';

describe('Media Handlers - Reference Parsing', () => {
  describe('parseMediaRef', () => {
    it('should parse note media reference with ordinal', () => {
      const result = parseMediaRef('notes_abc123_0');
      expect(result).toEqual({
        itemType: 'note',
        itemId: 'abc123',
        attachmentId: '0',
      });
    });

    it('should parse note media reference with higher ordinal', () => {
      const result = parseMediaRef('notes_test-note-id_42');
      expect(result).toEqual({
        itemType: 'note',
        itemId: 'test-note-id',
        attachmentId: '42',
      });
    });

    it('should parse task media reference', () => {
      const result = parseMediaRef('tasks_task-xyz_5');
      expect(result).toEqual({
        itemType: 'task',
        itemId: 'task-xyz',
        attachmentId: '5',
      });
    });

    it('should return null for legacy hash format', () => {
      const result = parseMediaRef('abc123def456789012345678901234567');
      expect(result).toBeNull();
    });

    it('should return null for invalid format', () => {
      expect(parseMediaRef('invalid')).toBeNull();
      expect(parseMediaRef('notes_')).toBeNull();
      expect(parseMediaRef('')).toBeNull();
      // Single component after prefix is not valid (needs itemId_attachmentId)
      expect(parseMediaRef('notes_onlyid')).toBeNull();
    });

    it('should handle noteId with underscores', () => {
      // Note: The regex is greedy, so it captures everything before the last underscore
      const result = parseMediaRef('notes_note_with_underscores_123');
      expect(result).toEqual({
        itemType: 'note',
        itemId: 'note_with_underscores',
        attachmentId: '123',
      });
    });

    it('should parse note media reference with base32 attachment ID', () => {
      const result = parseMediaRef('notes_abc-def-123_jjcpg6gw1hab7gr31ae1n74y24');
      expect(result).toEqual({
        itemType: 'note',
        itemId: 'abc-def-123',
        attachmentId: 'jjcpg6gw1hab7gr31ae1n74y24',
      });
    });

    it('should parse task media reference with base32 attachment ID', () => {
      const result = parseMediaRef('tasks_task-xyz_a1b2c3d4e5f6');
      expect(result).toEqual({
        itemType: 'task',
        itemId: 'task-xyz',
        attachmentId: 'a1b2c3d4e5f6',
      });
    });
  });

  describe('createMediaRef', () => {
    it('should create note media reference with ordinal', () => {
      const ref = createMediaRef('note', 'abc123', '0');
      expect(ref).toBe('notes_abc123_0');
    });

    it('should create task media reference with ordinal', () => {
      const ref = createMediaRef('task', 'task-xyz', '5');
      expect(ref).toBe('tasks_task-xyz_5');
    });

    it('should create note media reference with base32 attachment ID', () => {
      const ref = createMediaRef('note', 'abc123', 'jjcpg6gw1hab7gr31ae1n74y24');
      expect(ref).toBe('notes_abc123_jjcpg6gw1hab7gr31ae1n74y24');
    });

    it('should round-trip through parse with ordinal', () => {
      const originalRef = 'notes_my-note-id_7';
      const parsed = parseMediaRef(originalRef);
      expect(parsed).not.toBeNull();
      if (parsed) {
        const recreated = createMediaRef(parsed.itemType, parsed.itemId, parsed.attachmentId);
        expect(recreated).toBe(originalRef);
      }
    });

    it('should round-trip through parse with base32 ID', () => {
      const originalRef = 'notes_my-note-id_jjcpg6gw1hab7gr31ae1n74y24';
      const parsed = parseMediaRef(originalRef);
      expect(parsed).not.toBeNull();
      if (parsed) {
        const recreated = createMediaRef(parsed.itemType, parsed.itemId, parsed.attachmentId);
        expect(recreated).toBe(originalRef);
      }
    });
  });
});

describe('Media Handlers - Handler Registration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should be importable without errors', () => {
    // Just verify the module can be imported
    expect(parseMediaRef).toBeDefined();
    expect(createMediaRef).toBeDefined();
  });

  it('should have ipcMain mock available', () => {
    expect(ipcMain.handle).toBeDefined();
    expect(ipcMain.removeHandler).toBeDefined();
  });
});

/**
 * Media IPC Handlers Tests
 *
 * Tests for media storage operations via IPC handlers.
 * Phase 8: attachment IDs are 26-char Crockford base32 for concurrency safety.
 * Legacy ordinal-based refs are still supported for backward compatibility.
 *
 * @see ADR/Storage_Implementation_Tenets.md (Tenet 3: base32 attachment IDs)
 * @see plans/image-attachments/PLAN.md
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
    // === Base32 attachment ID tests (Phase 8) ===

    it('should parse note media reference with base32 attachmentId', () => {
      const result = parseMediaRef('notes_abc123_0a1b2c3d4e5f6g7h8j9kmn0pqr');
      expect(result).toEqual({
        itemType: 'note',
        itemId: 'abc123',
        attachmentId: '0a1b2c3d4e5f6g7h8j9kmn0pqr',
      });
    });

    it('should parse task media reference with base32 attachmentId', () => {
      const result = parseMediaRef('tasks_task-xyz_9v8w7x6y5z4a3b2c1d0e9f8g7h');
      expect(result).toEqual({
        itemType: 'task',
        itemId: 'task-xyz',
        attachmentId: '9v8w7x6y5z4a3b2c1d0e9f8g7h',
      });
    });

    it('should parse channel media reference with base32 attachmentId (gh#131)', () => {
      const result = parseMediaRef('channels_channel-xyz_9v8w7x6y5z4a3b2c1d0e9f8g7h');
      expect(result).toEqual({
        itemType: 'channel',
        itemId: 'channel-xyz',
        attachmentId: '9v8w7x6y5z4a3b2c1d0e9f8g7h',
      });
    });

    it('should parse note ref with hyphenated noteId and base32 attachmentId', () => {
      const result = parseMediaRef('notes_5Xwulp7vQOCoGo-BCzIxFA_0a1b2c3d4e5f6g7h8j9kmn0pqr');
      expect(result).toEqual({
        itemType: 'note',
        itemId: '5Xwulp7vQOCoGo-BCzIxFA',
        attachmentId: '0a1b2c3d4e5f6g7h8j9kmn0pqr',
      });
    });

    // === Legacy ordinal-based tests (backward compatibility) ===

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

    it('should parse task media reference with ordinal', () => {
      const result = parseMediaRef('tasks_task-xyz_5');
      expect(result).toEqual({
        itemType: 'task',
        itemId: 'task-xyz',
        attachmentId: '5',
      });
    });

    // === Invalid format tests ===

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

    it('should handle noteId with underscores and ordinal', () => {
      // The regex is greedy for itemId, so it captures everything before the last _segment
      const result = parseMediaRef('notes_note_with_underscores_123');
      expect(result).toEqual({
        itemType: 'note',
        itemId: 'note_with_underscores',
        attachmentId: '123',
      });
    });

    it('should handle noteId with underscores and base32 attachmentId', () => {
      const result = parseMediaRef('notes_note_with_underscores_0a1b2c3d4e5f6g7h8j9kmn0pqr');
      expect(result).toEqual({
        itemType: 'note',
        itemId: 'note_with_underscores',
        attachmentId: '0a1b2c3d4e5f6g7h8j9kmn0pqr',
      });
    });
  });

  describe('createMediaRef', () => {
    it('should create note media reference with base32 attachmentId', () => {
      const ref = createMediaRef('note', 'abc123', '0a1b2c3d4e5f6g7h8j9kmn0pqr');
      expect(ref).toBe('notes_abc123_0a1b2c3d4e5f6g7h8j9kmn0pqr');
    });

    it('should create task media reference with base32 attachmentId', () => {
      const ref = createMediaRef('task', 'task-xyz', '9v8w7x6y5z4a3b2c1d0e9f8g7h');
      expect(ref).toBe('tasks_task-xyz_9v8w7x6y5z4a3b2c1d0e9f8g7h');
    });

    it('should create channel media reference with base32 attachmentId (gh#131)', () => {
      const ref = createMediaRef('channel', 'channel-xyz', '9v8w7x6y5z4a3b2c1d0e9f8g7h');
      expect(ref).toBe('channels_channel-xyz_9v8w7x6y5z4a3b2c1d0e9f8g7h');
    });

    it('should create note media reference with ordinal string (backward compat)', () => {
      const ref = createMediaRef('note', 'abc123', '0');
      expect(ref).toBe('notes_abc123_0');
    });

    it('should create task media reference with ordinal string (backward compat)', () => {
      const ref = createMediaRef('task', 'task-xyz', '5');
      expect(ref).toBe('tasks_task-xyz_5');
    });

    it('should round-trip through parse with base32 attachmentId', () => {
      const originalRef = 'notes_my-note-id_0a1b2c3d4e5f6g7h8j9kmn0pqr';
      const parsed = parseMediaRef(originalRef);
      expect(parsed).not.toBeNull();
      if (parsed) {
        const recreated = createMediaRef(parsed.itemType, parsed.itemId, parsed.attachmentId);
        expect(recreated).toBe(originalRef);
      }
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

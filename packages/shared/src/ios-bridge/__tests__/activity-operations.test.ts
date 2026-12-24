/**
 * Activity Operations Tests
 *
 * Tests for processActivityFile, specifically verifying that all item types
 * (note, task, folder, project, media-note, media-task) are returned.
 */

import { processActivityFile, resetActivityWatermarks } from '../activity-operations.js';
import { activityWatermarks } from '../state.js';

// Mock the Swift callbacks that don't exist in Node.js
beforeAll(() => {
  (globalThis as Record<string, unknown>)._swiftSaveActivityWatermark = () => true;
  (globalThis as Record<string, unknown>)._swiftLoadActivityWatermarks = () => '[]';
});

beforeEach(() => {
  activityWatermarks.clear();
});

describe('processActivityFile - item type handling', () => {
  const ownProfileId = 'my-profile-id-123';
  const ownInstanceId = 'my-instance-id-456';
  const otherProfileId = 'other-profile-789';
  const otherInstanceId = 'other-instance-012';
  const filename = `${otherProfileId}.${otherInstanceId}.1700000000000.log`;

  it('should return note entries', () => {
    const content = 'note|note-id-1|1\n';
    const results = processActivityFile(filename, content, ownProfileId, ownInstanceId);

    expect(results.length).toBe(1);
    expect(results[0]!.itemType).toBe('note');
    expect(results[0]!.itemId).toBe('note-id-1');
    expect(results[0]!.sequence).toBe(1);
    expect(results[0]!.instanceId).toBe(otherInstanceId);
  });

  it('should return task entries', () => {
    const content = 'task|task-id-1|5\n';
    const results = processActivityFile(filename, content, ownProfileId, ownInstanceId);

    expect(results.length).toBe(1);
    expect(results[0]!.itemType).toBe('task');
    expect(results[0]!.itemId).toBe('task-id-1');
    expect(results[0]!.sequence).toBe(5);
  });

  it('should return folder entries', () => {
    const content = 'folder|sd-id-1|2\n';
    const results = processActivityFile(filename, content, ownProfileId, ownInstanceId);

    expect(results.length).toBe(1);
    expect(results[0]!.itemType).toBe('folder');
    expect(results[0]!.itemId).toBe('sd-id-1');
    expect(results[0]!.sequence).toBe(2);
  });

  it('should return project entries', () => {
    const content = 'project|sd-id-1|3\n';
    const results = processActivityFile(filename, content, ownProfileId, ownInstanceId);

    expect(results.length).toBe(1);
    expect(results[0]!.itemType).toBe('project');
    expect(results[0]!.itemId).toBe('sd-id-1');
    expect(results[0]!.sequence).toBe(3);
  });

  it('should return media-note entries', () => {
    const content = 'media-note|note-id-2|1\n';
    const results = processActivityFile(filename, content, ownProfileId, ownInstanceId);

    expect(results.length).toBe(1);
    expect(results[0]!.itemType).toBe('media-note');
    expect(results[0]!.itemId).toBe('note-id-2');
  });

  it('should return media-task entries', () => {
    const content = 'media-task|task-id-2|1\n';
    const results = processActivityFile(filename, content, ownProfileId, ownInstanceId);

    expect(results.length).toBe(1);
    expect(results[0]!.itemType).toBe('media-task');
    expect(results[0]!.itemId).toBe('task-id-2');
  });

  it('should return all item types from a mixed activity file', () => {
    const content =
      [
        'note|note-1|1',
        'task|task-1|2',
        'folder|sd-1|3',
        'project|sd-1|4',
        'media-note|note-2|5',
        'media-task|task-2|6',
      ].join('\n') + '\n';

    const results = processActivityFile(filename, content, ownProfileId, ownInstanceId);

    expect(results.length).toBe(6);

    const types = results.map((r) => r.itemType);
    expect(types).toContain('note');
    expect(types).toContain('task');
    expect(types).toContain('folder');
    expect(types).toContain('project');
    expect(types).toContain('media-note');
    expect(types).toContain('media-task');
  });

  it('should skip own instance files', () => {
    const ownFilename = `${ownProfileId}.${ownInstanceId}.1700000000000.log`;
    const content = 'note|note-1|1\n';
    const results = processActivityFile(ownFilename, content, ownProfileId, ownInstanceId);
    expect(results.length).toBe(0);
  });

  it('should process files from same profile but different instance', () => {
    // Same profileId, different instanceId — e.g. two instances of the same profile on one device.
    // With OR logic this was incorrectly skipped (profileId matched → return []).
    // With AND logic it is correctly processed (instanceId doesn't match → not own file).
    const otherInstanceFilename = `${ownProfileId}.${otherInstanceId}.1700000000000.log`;
    const content = 'note|note-1|1\n';
    const results = processActivityFile(
      otherInstanceFilename,
      content,
      ownProfileId,
      ownInstanceId
    );
    expect(results.length).toBe(1);
    expect(results[0]!.itemId).toBe('note-1');
  });

  it('should handle watermark-based incremental processing', () => {
    const content1 = 'note|note-1|1\ntask|task-1|2\n';
    const results1 = processActivityFile(filename, content1, ownProfileId, ownInstanceId);
    expect(results1.length).toBe(2);

    // Second call with same content — should return nothing (watermark advanced)
    const results2 = processActivityFile(filename, content1, ownProfileId, ownInstanceId);
    expect(results2.length).toBe(0);

    // Third call with appended content — should return only new entries
    const content3 = 'note|note-1|1\ntask|task-1|2\nfolder|sd-1|3\n';
    const results3 = processActivityFile(filename, content3, ownProfileId, ownInstanceId);
    expect(results3.length).toBe(1);
    expect(results3[0]!.itemType).toBe('folder');
  });

  it('should include itemId field (not just noteId) for backward compatibility', () => {
    const content = 'note|note-1|1\n';
    const results = processActivityFile(filename, content, ownProfileId, ownInstanceId);

    // Both itemId and noteId should be present
    expect(results[0]!.itemId).toBe('note-1');
    expect(results[0]!.noteId).toBe('note-1');
  });
});

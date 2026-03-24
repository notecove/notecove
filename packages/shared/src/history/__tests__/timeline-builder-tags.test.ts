/**
 * Tests for TimelineBuilder tag annotation feature.
 *
 * When tags (RevisionTag[]) are passed to buildTimeline(), each session
 * should be annotated with any tags whose createdAt falls within the
 * session's time range.
 */

import { TimelineBuilder, type ActivitySession } from '../timeline-builder.js';
import type { FileSystemAdapter } from '../../storage/types.js';
import type { RevisionTag } from '../../crdt/revision-tags-doc.js';

// Minimal mock of FileSystemAdapter that returns no log files
function makeEmptyFs(): FileSystemAdapter {
  return {
    exists: async () => false,
    mkdir: async () => {},
    readFile: async () => {
      throw new Error('ENOENT');
    },
    writeFile: async () => {},
    deleteFile: async () => {},
    listFiles: async () => [],
    listDirectories: async () => [],
  };
}

// Build a fake ActivitySession for tests
function makeSession(id: string, startTime: number, endTime: number): ActivitySession {
  return {
    id,
    startTime,
    endTime,
    updateCount: 1,
    instanceIds: ['instance-1'],
    updates: [],
    tags: [],
  };
}

// Build a fake RevisionTag
function makeTag(id: string, name: string, createdAt: number): RevisionTag {
  return { id, name, stateVector: new Uint8Array([1]), createdAt };
}

// Build a RevisionTag with an explicit historyTimestamp (the historical point being tagged)
function makeTagWithHistoryTimestamp(
  id: string,
  name: string,
  createdAt: number,
  historyTimestamp: number
): RevisionTag {
  return { id, name, stateVector: new Uint8Array([1]), createdAt, historyTimestamp };
}

describe('TimelineBuilder tag annotation', () => {
  it('annotates a session with a tag whose createdAt falls within it', () => {
    const builder = new TimelineBuilder(makeEmptyFs());

    const sessions: ActivitySession[] = [
      makeSession('s1', 1000, 5000),
      makeSession('s2', 10000, 15000),
    ];
    const tags: RevisionTag[] = [
      makeTag('t1', 'v1', 3000), // falls within s1
    ];

    builder.annotateSessionsWithTags(sessions, tags);

    expect(sessions[0]!.tags).toEqual([tags[0]]);
    expect(sessions[1]!.tags).toEqual([]);
  });

  it('annotates multiple sessions each with their own tags', () => {
    const builder = new TimelineBuilder(makeEmptyFs());

    const sessions: ActivitySession[] = [
      makeSession('s1', 1000, 5000),
      makeSession('s2', 10000, 15000),
    ];
    const tags: RevisionTag[] = [
      makeTag('t1', 'v1', 3000), // s1
      makeTag('t2', 'v2', 12000), // s2
    ];

    builder.annotateSessionsWithTags(sessions, tags);

    expect(sessions[0]!.tags).toEqual([tags[0]]);
    expect(sessions[1]!.tags).toEqual([tags[1]]);
  });

  it('assigns a tag to the session with the nearest endTime when createdAt is between sessions', () => {
    const builder = new TimelineBuilder(makeEmptyFs());

    const sessions: ActivitySession[] = [
      makeSession('s1', 1000, 5000),
      makeSession('s2', 10000, 15000),
    ];
    const tags: RevisionTag[] = [
      // createdAt 7000 is between s1 (ends 5000) and s2 (starts 10000)
      // nearest session end before createdAt is s1 (ends at 5000)
      makeTag('t1', 'gap-tag', 7000),
    ];

    builder.annotateSessionsWithTags(sessions, tags);

    // Should be assigned to s1 (the last session before the tag)
    expect(sessions[0]!.tags).toEqual([tags[0]]);
    expect(sessions[1]!.tags).toEqual([]);
  });

  it('assigns tag to first session if createdAt is before all sessions', () => {
    const builder = new TimelineBuilder(makeEmptyFs());

    const sessions: ActivitySession[] = [makeSession('s1', 1000, 5000)];
    const tags: RevisionTag[] = [
      makeTag('t1', 'early-tag', 500), // before all sessions
    ];

    builder.annotateSessionsWithTags(sessions, tags);

    expect(sessions[0]!.tags).toEqual([tags[0]]);
  });

  it('assigns tag to last session if createdAt is after all sessions', () => {
    const builder = new TimelineBuilder(makeEmptyFs());

    const sessions: ActivitySession[] = [makeSession('s1', 1000, 5000)];
    const tags: RevisionTag[] = [
      makeTag('t1', 'late-tag', 9999), // after all sessions
    ];

    builder.annotateSessionsWithTags(sessions, tags);

    expect(sessions[0]!.tags).toEqual([tags[0]]);
  });

  it('returns sessions with empty tags array when no tags provided', () => {
    const builder = new TimelineBuilder(makeEmptyFs());

    const sessions: ActivitySession[] = [makeSession('s1', 1000, 5000)];

    builder.annotateSessionsWithTags(sessions, []);

    expect(sessions[0]!.tags).toEqual([]);
  });

  it('handles no sessions gracefully', () => {
    const builder = new TimelineBuilder(makeEmptyFs());
    const tags = [makeTag('t1', 'v1', 1000)];

    // Should not throw
    expect(() => builder.annotateSessionsWithTags([], tags)).not.toThrow();
  });

  it('uses historyTimestamp over createdAt when placing the tag in a session', () => {
    const builder = new TimelineBuilder(makeEmptyFs());

    const sessions: ActivitySession[] = [
      makeSession('s1', 1000, 5000), // historical session from "yesterday"
      makeSession('s2', 10000, 15000), // current session from "today"
    ];

    // Tag created "now" (createdAt in s2's range) but points to a historical update in s1
    const tags: RevisionTag[] = [makeTagWithHistoryTimestamp('t1', 'snapshot', 12000, 3000)];

    builder.annotateSessionsWithTags(sessions, tags);

    // Should be placed in s1 (where historyTimestamp=3000 falls), not s2
    expect(sessions[0]!.tags).toEqual([tags[0]]);
    expect(sessions[1]!.tags).toEqual([]);
  });

  it('assigns multiple tags to the same session', () => {
    const builder = new TimelineBuilder(makeEmptyFs());

    const sessions: ActivitySession[] = [makeSession('s1', 1000, 5000)];
    const tags: RevisionTag[] = [makeTag('t1', 'v1.0', 2000), makeTag('t2', 'v1.1', 4000)];

    builder.annotateSessionsWithTags(sessions, tags);

    expect(sessions[0]!.tags).toHaveLength(2);
    expect(sessions[0]!.tags).toEqual(expect.arrayContaining(tags));
  });
});

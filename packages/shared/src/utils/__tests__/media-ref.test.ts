import { parseMediaRef, formatMediaRef } from '../media-ref.js';

describe('parseMediaRef', () => {
  it('parses a notes_ prefixed ref with a base32 attachmentId', () => {
    expect(parseMediaRef('notes_bxyjgzy6dgswnc2xpkznctj6cp_rwy837xjb50hn6x0v5v0kggz1j')).toEqual({
      prefix: 'notes',
      itemId: 'bxyjgzy6dgswnc2xpkznctj6cp',
      attachmentId: 'rwy837xjb50hn6x0v5v0kggz1j',
    });
  });

  it('parses a tasks_ prefixed ref (gh#106)', () => {
    expect(parseMediaRef('tasks_taskid123_att456')).toEqual({
      prefix: 'tasks',
      itemId: 'taskid123',
      attachmentId: 'att456',
    });
  });

  it('parses a channels_ prefixed ref (gh#131)', () => {
    expect(parseMediaRef('channels_channelid123_att456')).toEqual({
      prefix: 'channels',
      itemId: 'channelid123',
      attachmentId: 'att456',
    });
  });

  it('parses a legacy numeric ordinal attachmentId', () => {
    expect(parseMediaRef('notes_noteid_0')).toEqual({
      prefix: 'notes',
      itemId: 'noteid',
      attachmentId: '0',
    });
  });

  it('supports itemIds that themselves contain underscores via greedy match', () => {
    expect(parseMediaRef('notes_abc_123_myattachmentid')).toEqual({
      prefix: 'notes',
      itemId: 'abc_123',
      attachmentId: 'myattachmentid',
    });
  });

  it('returns null for a bare id with no prefix', () => {
    expect(parseMediaRef('bare-id')).toBeNull();
  });

  it('returns null for an unknown prefix', () => {
    expect(parseMediaRef('widgets_abc_def')).toBeNull();
  });

  it('returns null when the attachmentId segment contains unsafe/non-alphanumeric characters', () => {
    expect(parseMediaRef('tasks_taskid123_att456)[evil](javascript:alert(1)')).toBeNull();
  });

  it('returns null for a string with fewer than 3 underscore-delimited segments', () => {
    expect(parseMediaRef('notes_onlyoneid')).toBeNull();
  });
});

describe('formatMediaRef', () => {
  it('formats a notes ref', () => {
    expect(formatMediaRef('notes', 'noteid', 'att1')).toBe('notes_noteid_att1');
  });

  it('formats a tasks ref', () => {
    expect(formatMediaRef('tasks', 'taskid', 'att1')).toBe('tasks_taskid_att1');
  });

  it('formats a channels ref (gh#131)', () => {
    expect(formatMediaRef('channels', 'channelid', 'att1')).toBe('channels_channelid_att1');
  });

  it('round-trips through parseMediaRef', () => {
    const ref = formatMediaRef('tasks', 'abc_123', 'att456');
    expect(parseMediaRef(ref)).toEqual({
      prefix: 'tasks',
      itemId: 'abc_123',
      attachmentId: 'att456',
    });
  });
});

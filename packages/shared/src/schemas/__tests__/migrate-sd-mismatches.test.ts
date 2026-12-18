import {
  SdMismatchEntrySchema,
  MigrateSdMismatchesResultSchema,
} from '../migrate-sd-mismatches.js';

function validEntry(): unknown {
  return {
    taskId: 'task-1',
    taskSlug: 'WORK-abc',
    taskTitle: 'A task',
    taskSdId: 'sd-old',
    projectSlugPrefix: 'WORK',
    projectSdId: 'sd-new',
  };
}

describe('SdMismatchEntrySchema', () => {
  it('parses a dry-run entry with no migration outcome', () => {
    expect(() => SdMismatchEntrySchema.parse(validEntry())).not.toThrow();
  });

  it('parses a successfully migrated entry', () => {
    expect(() => SdMismatchEntrySchema.parse({ ...validEntry(), migrated: true })).not.toThrow();
  });

  it('parses a failed migration entry with an error message', () => {
    expect(() =>
      SdMismatchEntrySchema.parse({ ...validEntry(), migrated: false, error: 'move failed' })
    ).not.toThrow();
  });

  it('rejects a missing required field', () => {
    const { taskSdId: _t, ...rest } = validEntry() as Record<string, unknown>;
    expect(() => SdMismatchEntrySchema.parse(rest)).toThrow();
  });
});

describe('MigrateSdMismatchesResultSchema', () => {
  it('parses a dry-run result', () => {
    expect(() =>
      MigrateSdMismatchesResultSchema.parse({
        totalTasks: 10,
        mismatchCount: 1,
        dryRun: true,
        mismatches: [validEntry()],
      })
    ).not.toThrow();
  });

  it('parses a real-run result with migration outcomes', () => {
    expect(() =>
      MigrateSdMismatchesResultSchema.parse({
        totalTasks: 10,
        mismatchCount: 1,
        dryRun: false,
        mismatches: [{ ...validEntry(), migrated: true }],
      })
    ).not.toThrow();
  });

  it('parses a result with no mismatches', () => {
    expect(() =>
      MigrateSdMismatchesResultSchema.parse({
        totalTasks: 10,
        mismatchCount: 0,
        dryRun: false,
        mismatches: [],
      })
    ).not.toThrow();
  });

  it('rejects an unrecognized top-level key', () => {
    expect(() =>
      MigrateSdMismatchesResultSchema.parse({
        totalTasks: 10,
        mismatchCount: 0,
        dryRun: false,
        mismatches: [],
        extra: 1,
      })
    ).toThrow();
  });
});

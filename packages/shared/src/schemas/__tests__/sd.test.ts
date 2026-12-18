import {
  SdEncryptionDetailsSchema,
  SdLockInfoSchema,
  MigratedSdInfoSchema,
  SdStatusOverviewSchema,
  SdBasicInfoSchema,
  SdEncryptedCreateResultSchema,
  SdAttachResultSchema,
  SdListResultSchema,
} from '../sd.js';

describe('SdEncryptionDetailsSchema', () => {
  function valid(): unknown {
    return {
      sdId: 'sd-1',
      name: 'My SD',
      locked: false,
      mode: 'passwordless',
      passwordlessAvailable: true,
      slots: [{ slotId: 'slot-1', kind: 'passphrase', createdAt: 1000 }],
    };
  }

  it('parses valid encryption details', () => {
    expect(() => SdEncryptionDetailsSchema.parse(valid())).not.toThrow();
  });

  it('parses with a null mode (not encrypted)', () => {
    expect(() => SdEncryptionDetailsSchema.parse({ ...valid(), mode: null })).not.toThrow();
  });

  it('parses with no slots', () => {
    expect(() => SdEncryptionDetailsSchema.parse({ ...valid(), slots: [] })).not.toThrow();
  });

  it('rejects an invalid slot kind', () => {
    expect(() =>
      SdEncryptionDetailsSchema.parse({
        ...valid(),
        slots: [{ slotId: 'slot-1', kind: 'biometric', createdAt: 1000 }],
      })
    ).toThrow();
  });

  it('rejects an unrecognized top-level key', () => {
    expect(() => SdEncryptionDetailsSchema.parse({ ...valid(), extra: 1 })).toThrow();
  });
});

describe('SdLockInfoSchema', () => {
  it('parses a valid lock info entry', () => {
    expect(() =>
      SdLockInfoSchema.parse({ sdId: 'sd-1', name: 'My SD', locked: true, mode: 'password' })
    ).not.toThrow();
  });

  it('parses with a null mode', () => {
    expect(() =>
      SdLockInfoSchema.parse({ sdId: 'sd-1', name: 'My SD', locked: false, mode: null })
    ).not.toThrow();
  });
});

describe('MigratedSdInfoSchema', () => {
  it('parses a valid migrated SD entry', () => {
    expect(() =>
      MigratedSdInfoSchema.parse({
        sdId: 'sd-1',
        name: 'My SD',
        targetSdId: 'sd-2',
        direction: 'encrypt',
      })
    ).not.toThrow();
  });

  it('rejects an invalid direction', () => {
    expect(() =>
      MigratedSdInfoSchema.parse({
        sdId: 'sd-1',
        name: 'My SD',
        targetSdId: 'sd-2',
        direction: 'sideways',
      })
    ).toThrow();
  });
});

describe('SdStatusOverviewSchema', () => {
  it('parses an overview with both lists empty', () => {
    expect(() => SdStatusOverviewSchema.parse({ encrypted: [], frozen: [] })).not.toThrow();
  });

  it('parses an overview with entries in both lists', () => {
    expect(() =>
      SdStatusOverviewSchema.parse({
        encrypted: [{ sdId: 'sd-1', name: 'My SD', locked: false, mode: 'passwordless' }],
        frozen: [{ sdId: 'sd-2', name: 'Old SD', targetSdId: 'sd-3', direction: 'decrypt' }],
      })
    ).not.toThrow();
  });
});

describe('SdBasicInfoSchema', () => {
  it('parses a valid basic SD info (plain create/rename --json)', () => {
    expect(() =>
      SdBasicInfoSchema.parse({ id: 'sd-1', name: 'My SD', path: '/path/to/sd' })
    ).not.toThrow();
  });

  it('rejects an unrecognized top-level key (e.g. mode, which plain create/rename never print)', () => {
    expect(() =>
      SdBasicInfoSchema.parse({ id: 'sd-1', name: 'My SD', path: '/path/to/sd', mode: 'password' })
    ).toThrow();
  });
});

describe('SdAttachResultSchema', () => {
  it('parses a plain attach result without mode', () => {
    expect(() =>
      SdAttachResultSchema.parse({ id: 'sd-1', name: 'My SD', path: '/path/to/sd' })
    ).not.toThrow();
  });

  it('parses an encrypted attach result with mode', () => {
    expect(() =>
      SdAttachResultSchema.parse({
        id: 'sd-1',
        name: 'My SD',
        path: '/path/to/sd',
        mode: 'passwordless',
      })
    ).not.toThrow();
  });

  it('rejects a recoveryKey (sd attach never returns one)', () => {
    expect(() =>
      SdAttachResultSchema.parse({
        id: 'sd-1',
        name: 'My SD',
        path: '/path/to/sd',
        mode: 'passwordless',
        recoveryKey: 'RK-ABCD-1234',
      })
    ).toThrow();
  });
});

describe('SdListResultSchema', () => {
  it('parses an empty list', () => {
    expect(() => SdListResultSchema.parse([])).not.toThrow();
  });

  it('parses a list of basic SD info entries', () => {
    expect(() =>
      SdListResultSchema.parse([
        { id: 'sd-1', name: 'My SD', path: '/path/to/sd' },
        { id: 'sd-2', name: 'Other SD', path: '/path/to/other' },
      ])
    ).not.toThrow();
  });

  it('rejects an entry with an unrecognized key', () => {
    expect(() =>
      SdListResultSchema.parse([{ id: 'sd-1', name: 'My SD', path: '/path/to/sd', mode: 'x' }])
    ).toThrow();
  });
});

describe('SdEncryptedCreateResultSchema', () => {
  it('parses a valid encrypted-create result with recovery key', () => {
    expect(() =>
      SdEncryptedCreateResultSchema.parse({
        id: 'sd-1',
        name: 'My SD',
        path: '/path/to/sd',
        recoveryKey: 'RK-ABCD-1234',
        mode: 'passwordless',
      })
    ).not.toThrow();
  });

  it('parses without a recovery key (when --recovery-key-file is used)', () => {
    expect(() =>
      SdEncryptedCreateResultSchema.parse({
        id: 'sd-1',
        name: 'My SD',
        path: '/path/to/sd',
        mode: 'password',
      })
    ).not.toThrow();
  });
});

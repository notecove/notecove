import {
  ENCRYPTION_BETA,
  ENCRYPTION_BETA_WARNING,
  ENCRYPTION_BETA_ACK_LABEL,
  ENCRYPTION_BETA_CONVERT_NOTE,
} from '../../index';

describe('encryption beta notice', () => {
  it('is flagged as beta', () => {
    expect(ENCRYPTION_BETA).toBe(true);
  });

  it('warns that encryption is beta and that notes could be lost', () => {
    expect(ENCRYPTION_BETA_WARNING).toMatch(/beta/i);
    expect(ENCRYPTION_BETA_WARNING).toMatch(/lose/i);
    expect(ENCRYPTION_BETA_WARNING).toMatch(/backup/i);
  });

  it('has an acknowledgement label mentioning beta and data loss', () => {
    expect(ENCRYPTION_BETA_ACK_LABEL).toMatch(/beta/i);
    expect(ENCRYPTION_BETA_ACK_LABEL).toMatch(/lose/i);
  });

  it('tells converting users the original unencrypted space is kept untouched', () => {
    expect(ENCRYPTION_BETA_CONVERT_NOTE).toMatch(/original/i);
    expect(ENCRYPTION_BETA_CONVERT_NOTE).toMatch(/untouched/i);
  });
});

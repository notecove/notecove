import { SuccessResultSchema } from '../success-result.js';

describe('SuccessResultSchema', () => {
  it('parses {success: boolean}', () => {
    expect(() => SuccessResultSchema.parse({ success: true })).not.toThrow();
    expect(() => SuccessResultSchema.parse({ success: false })).not.toThrow();
  });

  it('rejects an object missing success', () => {
    expect(() => SuccessResultSchema.parse({})).toThrow();
  });

  it('rejects an object with an extra undeclared key (strict-mode leak detection)', () => {
    expect(() => SuccessResultSchema.parse({ success: true, warning: 'leak' })).toThrow();
  });
});

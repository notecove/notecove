/**
 * Jest mock for the `jose` library.
 *
 * The desktop Jest environment runs in CJS mode, but `jose` v6 is ESM-only.
 * Desktop tests that use EntitlementValidator mock it entirely and never call
 * real jose functions, so this stub is sufficient to allow the shared CJS dist
 * to load without throwing a SyntaxError.
 */

export const jwtVerify = jest
  .fn()
  .mockRejectedValue(new Error('jose mock: jwtVerify not configured'));
export const importJWK = jest
  .fn()
  .mockRejectedValue(new Error('jose mock: importJWK not configured'));
export const generateKeyPair = jest
  .fn()
  .mockRejectedValue(new Error('jose mock: generateKeyPair not configured'));
export const exportJWK = jest
  .fn()
  .mockRejectedValue(new Error('jose mock: exportJWK not configured'));
export const SignJWT = jest.fn().mockImplementation(() => ({
  setProtectedHeader: jest.fn().mockReturnThis(),
  setIssuedAt: jest.fn().mockReturnThis(),
  setSubject: jest.fn().mockReturnThis(),
  setExpirationTime: jest.fn().mockReturnThis(),
  sign: jest.fn().mockRejectedValue(new Error('jose mock: SignJWT.sign not configured')),
}));

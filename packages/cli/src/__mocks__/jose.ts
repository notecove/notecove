/**
 * Mock for jose (ESM-only) in cli CJS Jest environment.
 * The cli test suite doesn't exercise JWT validation directly —
 * this stub prevents the ESM syntax error when @notecove/shared CJS dist is loaded.
 */

export const jwtVerify = jest
  .fn()
  .mockRejectedValue(new Error('jose mock: jwtVerify not configured'));
export const importJWK = jest
  .fn()
  .mockRejectedValue(new Error('jose mock: importJWK not configured'));
export const generateKeyPair = jest.fn().mockResolvedValue({ privateKey: {}, publicKey: {} });
export const exportJWK = jest.fn().mockResolvedValue({});
export const SignJWT = jest.fn().mockImplementation(() => ({
  setProtectedHeader: jest.fn().mockReturnThis(),
  setIssuedAt: jest.fn().mockReturnThis(),
  setIssuer: jest.fn().mockReturnThis(),
  setAudience: jest.fn().mockReturnThis(),
  setExpirationTime: jest.fn().mockReturnThis(),
  sign: jest.fn().mockResolvedValue('mock.jwt.token'),
}));

// Jest mock for jose (ESM-only JWT library, incompatible with Jest CJS mode)
// The entitlements system is only used on iOS; desktop removed it in v1.0.3.
export const importJWK = jest.fn().mockResolvedValue({});
export const jwtVerify = jest.fn().mockResolvedValue({ payload: {}, protectedHeader: {} });
export const SignJWT = jest.fn().mockImplementation(() => ({
  setProtectedHeader: jest.fn().mockReturnThis(),
  setIssuedAt: jest.fn().mockReturnThis(),
  setExpirationTime: jest.fn().mockReturnThis(),
  sign: jest.fn().mockResolvedValue('mock-jwt-token'),
}));
export const exportJWK = jest.fn().mockResolvedValue({});
export const generateKeyPair = jest.fn().mockResolvedValue({ publicKey: {}, privateKey: {} });

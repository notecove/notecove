/**
 * Tests for DesktopEntitlementService
 *
 * EntitlementValidator is mocked — JWT validation is already tested in
 * the shared package. These tests focus on: loading priority (env/file/keychain),
 * dev bypass, activate/deactivate, and getLicenseStatus.
 *
 * keytar is mocked — no real OS keychain calls.
 */

import { Feature } from '@notecove/shared';

// Mock keytar
jest.mock('keytar', () => ({
  getPassword: jest.fn(),
  setPassword: jest.fn(),
  deletePassword: jest.fn(),
}));

// Mock EntitlementValidator from shared
// Note: we do NOT use jest.requireActual here because @notecove/shared's source
// imports jose (ESM-only) which can't be loaded in the desktop CJS Jest env.
// We provide only the values this test needs inline.
jest.mock('@notecove/shared', () => ({
  Feature: { BIBTEX: 'bibtex' },
  EntitlementValidator: {
    validateLicense: jest.fn(),
    isFeatureEntitled: jest.fn(),
  },
}));

import * as keytar from 'keytar';
import { EntitlementValidator } from '@notecove/shared';
import { DesktopEntitlementService } from '../entitlements/desktop-entitlement-service.js';
import type { LicensePayload } from '@notecove/shared';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makePayload(features: string[] = [Feature.BIBTEX]): LicensePayload {
  return {
    sub: 'user-123',
    email: 'test@example.com',
    features,
    licenseType: 'one_time',
    issuedAt: Math.floor(Date.now() / 1000),
    expiresAt: null,
  };
}

const mockGetPassword = keytar.getPassword as jest.Mock;
const mockSetPassword = keytar.setPassword as jest.Mock;
const mockDeletePassword = keytar.deletePassword as jest.Mock;
const mockValidate = EntitlementValidator.validateLicense as jest.Mock;
const mockIsEntitled = EntitlementValidator.isFeatureEntitled as jest.Mock;

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('DesktopEntitlementService', () => {
  const FAKE_KEY_JWK = { kty: 'OKP', crv: 'Ed25519', x: 'fake' } as JsonWebKey;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env['NOTECOVE_LICENSE_KEY'];
    // Default: invalid
    mockValidate.mockResolvedValue({ valid: false, reason: 'no license' });
    mockIsEntitled.mockReturnValue(false);
  });

  describe('isFeatureEntitled — no valid license', () => {
    it('returns false when no license is stored anywhere', async () => {
      mockGetPassword.mockResolvedValue(null);
      const svc = new DesktopEntitlementService(FAKE_KEY_JWK);
      await svc.initialize();
      expect(svc.isFeatureEntitled(Feature.BIBTEX)).toBe(false);
    });
  });

  describe('license loading priority', () => {
    it('loads from NOTECOVE_LICENSE_KEY env var first', async () => {
      process.env['NOTECOVE_LICENSE_KEY'] = 'env-jwt-token';
      const payload = makePayload([Feature.BIBTEX]);
      mockValidate.mockResolvedValue({ valid: true, payload });
      mockIsEntitled.mockReturnValue(true);

      const svc = new DesktopEntitlementService(FAKE_KEY_JWK);
      await svc.initialize();

      expect(mockValidate).toHaveBeenCalledWith('env-jwt-token', FAKE_KEY_JWK, expect.any(Object));
      expect(mockGetPassword).not.toHaveBeenCalled();
      expect(svc.isFeatureEntitled(Feature.BIBTEX)).toBe(true);
    });

    it('falls back to keychain when env var is absent', async () => {
      mockGetPassword.mockResolvedValue('keychain-jwt-token');
      const payload = makePayload([Feature.BIBTEX]);
      mockValidate.mockResolvedValue({ valid: true, payload });
      mockIsEntitled.mockReturnValue(true);

      const svc = new DesktopEntitlementService(FAKE_KEY_JWK);
      await svc.initialize();

      expect(mockGetPassword).toHaveBeenCalledWith('notecove', 'license');
      expect(mockValidate).toHaveBeenCalledWith(
        'keychain-jwt-token',
        FAKE_KEY_JWK,
        expect.any(Object)
      );
      expect(svc.isFeatureEntitled(Feature.BIBTEX)).toBe(true);
    });

    it('returns false when keychain returns invalid JWT', async () => {
      mockGetPassword.mockResolvedValue('bad-jwt');
      mockValidate.mockResolvedValue({ valid: false, reason: 'bad signature' });

      const svc = new DesktopEntitlementService(FAKE_KEY_JWK);
      await svc.initialize();
      expect(svc.isFeatureEntitled(Feature.BIBTEX)).toBe(false);
    });

    it('returns false when keychain returns null', async () => {
      mockGetPassword.mockResolvedValue(null);

      const svc = new DesktopEntitlementService(FAKE_KEY_JWK);
      await svc.initialize();
      expect(svc.isFeatureEntitled(Feature.BIBTEX)).toBe(false);
      expect(mockValidate).not.toHaveBeenCalled();
    });
  });

  describe('dev mode', () => {
    it('grants all features without any license in dev mode', async () => {
      mockGetPassword.mockResolvedValue(null);
      const svc = new DesktopEntitlementService(FAKE_KEY_JWK, { devMode: true });
      await svc.initialize();
      expect(svc.isFeatureEntitled(Feature.BIBTEX)).toBe(true);
      expect(mockValidate).not.toHaveBeenCalled();
    });
  });

  describe('activate', () => {
    it('validates the JWT and stores it in keychain on success', async () => {
      const payload = makePayload([Feature.BIBTEX]);
      mockValidate.mockResolvedValue({ valid: true, payload });
      mockSetPassword.mockResolvedValue(undefined);

      const svc = new DesktopEntitlementService(FAKE_KEY_JWK);
      await svc.activate('new-jwt');

      expect(mockValidate).toHaveBeenCalledWith('new-jwt', FAKE_KEY_JWK, expect.any(Object));
      expect(mockSetPassword).toHaveBeenCalledWith('notecove', 'license', 'new-jwt');
    });

    it('throws and does not store when JWT is invalid', async () => {
      mockValidate.mockResolvedValue({ valid: false, reason: 'bad sig' });

      const svc = new DesktopEntitlementService(FAKE_KEY_JWK);
      await expect(svc.activate('bad-jwt')).rejects.toThrow();
      expect(mockSetPassword).not.toHaveBeenCalled();
    });
  });

  describe('deactivate', () => {
    it('removes from keychain and clears cached payload', async () => {
      // Set up an active license first
      const payload = makePayload([Feature.BIBTEX]);
      mockGetPassword.mockResolvedValue('active-jwt');
      mockValidate.mockResolvedValue({ valid: true, payload });
      mockIsEntitled.mockReturnValue(true);
      mockDeletePassword.mockResolvedValue(true);

      const svc = new DesktopEntitlementService(FAKE_KEY_JWK);
      await svc.initialize();
      expect(svc.isFeatureEntitled(Feature.BIBTEX)).toBe(true);

      // Now deactivate
      mockIsEntitled.mockReturnValue(false);
      await svc.deactivate();

      expect(mockDeletePassword).toHaveBeenCalledWith('notecove', 'license');
      expect(svc.isFeatureEntitled(Feature.BIBTEX)).toBe(false);
    });
  });

  describe('getLicenseStatus', () => {
    it('returns active status with email and features when licensed', async () => {
      const payload = makePayload([Feature.BIBTEX]);
      mockGetPassword.mockResolvedValue('active-jwt');
      mockValidate.mockResolvedValue({ valid: true, payload });

      const svc = new DesktopEntitlementService(FAKE_KEY_JWK);
      await svc.initialize();
      const status = svc.getLicenseStatus();

      expect(status.active).toBe(true);
      expect(status.email).toBe('test@example.com');
      expect(status.features).toContain(Feature.BIBTEX);
      expect(status.licenseType).toBe('one_time');
    });

    it('returns inactive status when no valid license', async () => {
      mockGetPassword.mockResolvedValue(null);

      const svc = new DesktopEntitlementService(FAKE_KEY_JWK);
      await svc.initialize();
      const status = svc.getLicenseStatus();

      expect(status.active).toBe(false);
      expect(status.email).toBeUndefined();
    });
  });
});

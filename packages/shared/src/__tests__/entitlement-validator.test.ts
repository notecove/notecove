/**
 * Tests for EntitlementValidator
 *
 * Uses jose to generate real Ed25519 key pairs and sign JWTs,
 * so these tests validate actual cryptographic verification.
 */

import { generateKeyPair, SignJWT, exportJWK } from 'jose';
import {
  EntitlementValidator,
  Feature,
  GRACE_PERIOD_NORMAL_MS,
  type LicensePayload,
} from '../entitlements/index.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function makeKeyPair() {
  return generateKeyPair('EdDSA', { crv: 'Ed25519' });
}

function nowSecs() {
  return Math.floor(Date.now() / 1000);
}

async function signLicense(
  payload: Partial<LicensePayload> & { features: string[] },
  privateKey: CryptoKey,
  overrides?: { expiresAt?: number | null }
): Promise<string> {
  const now = nowSecs();
  const expiresAt =
    overrides?.expiresAt !== undefined ? overrides.expiresAt : (payload.expiresAt ?? null);

  const claims: Record<string, unknown> = {
    sub: payload.sub ?? 'user-123',
    email: payload.email ?? 'test@example.com',
    features: payload.features,
    licenseType: payload.licenseType ?? 'one_time',
    issuedAt: payload.issuedAt ?? now,
    expiresAt,
  };

  let builder = new SignJWT(claims)
    .setProtectedHeader({ alg: 'EdDSA' })
    .setIssuedAt(now)
    .setSubject(claims.sub as string);

  if (expiresAt != null) {
    builder = builder.setExpirationTime(new Date(expiresAt * 1000));
  }

  return builder.sign(privateKey);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('EntitlementValidator', () => {
  let privateKey: CryptoKey;
  let publicKey: CryptoKey;
  let publicKeyJwk: JsonWebKey;

  beforeAll(async () => {
    const kp = await makeKeyPair();
    privateKey = kp.privateKey;
    publicKey = kp.publicKey;
    publicKeyJwk = await exportJWK(publicKey);
  });

  describe('valid license', () => {
    it('returns valid=true and payload for a valid JWT with matching feature', async () => {
      const jwt = await signLicense({ features: [Feature.BIBTEX] }, privateKey);
      const result = await EntitlementValidator.validateLicense(jwt, publicKeyJwk);
      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.payload.features).toContain(Feature.BIBTEX);
      }
    });

    it('isFeatureEntitled returns true for a granted feature', async () => {
      const jwt = await signLicense({ features: [Feature.BIBTEX] }, privateKey);
      const result = await EntitlementValidator.validateLicense(jwt, publicKeyJwk);
      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(EntitlementValidator.isFeatureEntitled(result.payload, Feature.BIBTEX)).toBe(true);
      }
    });

    it('isFeatureEntitled returns false for a feature not in the license', async () => {
      const jwt = await signLicense({ features: [] }, privateKey);
      const result = await EntitlementValidator.validateLicense(jwt, publicKeyJwk);
      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(EntitlementValidator.isFeatureEntitled(result.payload, Feature.BIBTEX)).toBe(false);
      }
    });

    it('accepts a license with null expiresAt (one-time purchase, never expires)', async () => {
      const jwt = await signLicense({ features: [Feature.BIBTEX], expiresAt: null }, privateKey);
      const result = await EntitlementValidator.validateLicense(jwt, publicKeyJwk);
      expect(result.valid).toBe(true);
    });
  });

  describe('expired license', () => {
    it('returns valid=false for a license expired beyond the grace period', async () => {
      const expiredAt = nowSecs() - Math.floor(GRACE_PERIOD_NORMAL_MS / 1000) - 1;
      const jwt = await signLicense({ features: [Feature.BIBTEX] }, privateKey, {
        expiresAt: expiredAt,
      });
      const result = await EntitlementValidator.validateLicense(jwt, publicKeyJwk);
      expect(result.valid).toBe(false);
    });

    it('returns valid=true for a license expired but within the grace period', async () => {
      // Expired 1 hour ago — still within 30-day grace
      const expiredAt = nowSecs() - 3600;
      const jwt = await signLicense({ features: [Feature.BIBTEX] }, privateKey, {
        expiresAt: expiredAt,
      });
      const result = await EntitlementValidator.validateLicense(jwt, publicKeyJwk);
      expect(result.valid).toBe(true);
    });

    it('returns valid=true with paranoid grace period for license expired 60 days ago', async () => {
      const expiredAt = nowSecs() - 60 * 24 * 60 * 60;
      const jwt = await signLicense({ features: [Feature.BIBTEX] }, privateKey, {
        expiresAt: expiredAt,
      });
      // Normal grace (30 days) → invalid
      const normal = await EntitlementValidator.validateLicense(jwt, publicKeyJwk, {
        paranoidMode: false,
      });
      expect(normal.valid).toBe(false);
      // Paranoid grace (180 days) → valid
      const paranoid = await EntitlementValidator.validateLicense(jwt, publicKeyJwk, {
        paranoidMode: true,
      });
      expect(paranoid.valid).toBe(true);
    });
  });

  describe('invalid signature', () => {
    it('returns valid=false when the JWT is signed with a different key', async () => {
      const otherKp = await makeKeyPair();
      const jwt = await signLicense({ features: [Feature.BIBTEX] }, otherKp.privateKey);
      const result = await EntitlementValidator.validateLicense(jwt, publicKeyJwk);
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.reason).toContain('signature');
      }
    });

    it('returns valid=false for a tampered JWT payload', async () => {
      const jwt = await signLicense({ features: [Feature.BIBTEX] }, privateKey);
      // Corrupt the payload section
      const parts = jwt.split('.');
      const tamperedPayload = Buffer.from(
        JSON.stringify({ features: ['all'], expiresAt: null }),
        'utf8'
      ).toString('base64url');
      const tampered = [parts[0], tamperedPayload, parts[2]].join('.');
      const result = await EntitlementValidator.validateLicense(tampered, publicKeyJwk);
      expect(result.valid).toBe(false);
    });
  });

  describe('missing or malformed input', () => {
    it('returns valid=false for null/empty JWT', async () => {
      const result = await EntitlementValidator.validateLicense(null, publicKeyJwk);
      expect(result.valid).toBe(false);
    });

    it('returns valid=false for a non-JWT string', async () => {
      const result = await EntitlementValidator.validateLicense('not-a-jwt', publicKeyJwk);
      expect(result.valid).toBe(false);
    });
  });

  describe('dev mode bypass', () => {
    it('isFeatureEntitled returns true in dev mode regardless of features', () => {
      const devPayload: LicensePayload = {
        sub: 'dev',
        email: 'dev@dev',
        features: [],
        licenseType: 'one_time',
        issuedAt: nowSecs(),
        expiresAt: null,
      };
      expect(EntitlementValidator.isFeatureEntitled(devPayload, Feature.BIBTEX, true)).toBe(true);
    });
  });
});

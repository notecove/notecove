/**
 * EntitlementValidator
 *
 * Pure JWT validation logic — no keychain, no IPC, no side effects.
 * Uses jose for Ed25519 (EdDSA) signature verification.
 *
 * Callers supply the public key JWK. The embedded production public key
 * lives in the desktop package (packages/desktop/src/main/entitlements/).
 */

import { jwtVerify, importJWK } from 'jose';
import {
  Feature,
  GRACE_PERIOD_NORMAL_MS,
  GRACE_PERIOD_PARANOID_MS,
  type LicensePayload,
  type ValidationResult,
} from './types.js';

export interface ValidateOptions {
  /** Use the extended 180-day grace period (paranoid / offline mode). Default: false. */
  paranoidMode?: boolean;
  /**
   * Override the current time (ms since epoch) — for testing only.
   * Omit in production.
   */
  nowMs?: number;
}

export class EntitlementValidator {
  /**
   * Validate a license JWT string.
   *
   * Checks:
   *  1. Ed25519 signature against the provided public key JWK
   *  2. Expiry + grace period (null expiresAt = never expires)
   *
   * Deliberately does NOT check `boundTo` (deferred — requires platform
   * integration for iCloud account ID or machine fingerprint).
   *
   * @param jwt   Raw JWT string (or null/undefined — returns invalid)
   * @param publicKeyJwk  Ed25519 public key in JWK format
   * @param opts  Validation options
   */
  static async validateLicense(
    jwt: string | null | undefined,
    publicKeyJwk: JsonWebKey,
    opts: ValidateOptions = {}
  ): Promise<ValidationResult> {
    if (!jwt || typeof jwt !== 'string') {
      return { valid: false, reason: 'No license JWT provided' };
    }

    let payload: LicensePayload;

    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call
      const key = await importJWK(publicKeyJwk, 'EdDSA');
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call
      const { payload: raw } = await jwtVerify(jwt, key, {
        // Disable jose's built-in expiry check — we apply our own with grace period
        clockTolerance: Infinity,
      });
      payload = raw as unknown as LicensePayload;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        valid: false,
        reason: `Invalid signature or malformed JWT: ${message}`,
      };
    }

    // Expiry check with grace period
    if (payload.expiresAt != null) {
      const nowMs = opts.nowMs ?? Date.now();
      const gracePeriodMs = opts.paranoidMode ? GRACE_PERIOD_PARANOID_MS : GRACE_PERIOD_NORMAL_MS;
      const expiryWithGraceMs = payload.expiresAt * 1000 + gracePeriodMs;

      if (nowMs > expiryWithGraceMs) {
        return {
          valid: false,
          reason: `License expired and grace period has passed`,
        };
      }
    }

    return { valid: true, payload };
  }

  /**
   * Check whether a validated payload grants a specific feature.
   *
   * @param payload  A validated LicensePayload (from validateLicense)
   * @param feature  The feature to check
   * @param devMode  If true, always returns true (dev/test bypass)
   */
  static isFeatureEntitled(payload: LicensePayload, feature: Feature, devMode = false): boolean {
    if (devMode) return true;
    return payload.features.includes(feature);
  }
}

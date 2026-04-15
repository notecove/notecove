/**
 * Entitlements for NoteCove
 *
 * Entitlements are user-purchased capabilities validated via a signed JWT.
 * Unlike feature flags (developer toggles), entitlements are per-user
 * and controlled by the license system.
 */

/**
 * Purchasable features that can appear in a license JWT's `features` array.
 */
export enum Feature {
  BIBTEX = 'bibtex',
}

/**
 * License type — one-time purchase or recurring subscription.
 */
export type LicenseType = 'one_time' | 'subscription';

/**
 * Payload of a NoteCove license JWT (EdDSA / Ed25519 signed).
 *
 * Matches the design in Feature Entitlements — Design Note.
 */
export interface LicensePayload {
  /** Opaque user ID */
  sub: string;
  /** User email — display only */
  email: string;
  /** Granted feature set */
  features: string[];
  /** License type */
  licenseType: LicenseType;
  /** Unix timestamp (seconds) when the license was issued */
  issuedAt: number;
  /** Unix timestamp (seconds) when the license expires, or null for one-time */
  expiresAt: number | null;
  /**
   * Optional: app versions released before this ISO date string are valid.
   * Enforcement deferred — not yet checked.
   */
  versionCutoff?: string;
  /**
   * Optional: iCloud account record ID or machine fingerprint binding.
   * Deferred — not yet checked.
   */
  boundTo?: string;
}

/**
 * Result of validating a license JWT.
 */
export type ValidationResult =
  | { valid: true; payload: LicensePayload }
  | { valid: false; reason: string };

/**
 * Grace period after expiry before a license is treated as invalid.
 * Normal mode: 30 days. Paranoid (no-internet) mode: 180 days.
 */
export const GRACE_PERIOD_NORMAL_MS = 30 * 24 * 60 * 60 * 1000;
export const GRACE_PERIOD_PARANOID_MS = 180 * 24 * 60 * 60 * 1000;

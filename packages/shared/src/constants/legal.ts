/**
 * Legal terms version constants
 *
 * This file provides access to the current legal terms version.
 * The version is embedded at build time from legal-version.json (repo root)
 * via scripts/generate-legal-version.mjs.
 *
 * When the Terms of Service or Privacy Policy changes, update the version
 * in legal-version.json, rebuild @notecove/shared, and both desktop and iOS
 * apps will detect the change and prompt users to re-accept.
 */

import { LEGAL_VERSION_CONFIG } from './legal-version.generated.js';

/**
 * Legal version configuration from legal-version.json
 */
export interface LegalVersionConfig {
  version: string;
  lastUpdated: string;
  description: string;
}

/**
 * Get the current legal terms version
 *
 * @returns The legal version configuration (embedded at build time)
 */
export function getLegalVersion(): LegalVersionConfig {
  return LEGAL_VERSION_CONFIG;
}

/**
 * Get just the version string (e.g., "1.0.1")
 *
 * @returns The legal terms version string
 */
export function getCurrentLegalVersion(): string {
  return LEGAL_VERSION_CONFIG.version;
}

/**
 * Check if a stored version matches the current version
 *
 * @param storedVersion - The version string previously accepted by the user
 * @returns True if versions match, false otherwise
 */
export function isLegalVersionCurrent(storedVersion: string | null | undefined): boolean {
  if (!storedVersion) {
    return false;
  }
  return storedVersion === LEGAL_VERSION_CONFIG.version;
}

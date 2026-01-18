/**
 * Legal terms version constants
 *
 * This file provides access to the current legal terms version.
 * The version is stored in legal-version.json at the repository root.
 *
 * When the Terms of Service or Privacy Policy changes, update the version
 * in legal-version.json and both desktop and iOS apps will detect the change
 * and prompt users to re-accept the updated terms.
 */

import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Legal version configuration from legal-version.json
 */
export interface LegalVersionConfig {
  version: string;
  lastUpdated: string;
  description: string;
}

/**
 * Get the current legal terms version from legal-version.json
 *
 * This function reads the version at runtime from the legal-version.json file
 * located at the repository root.
 *
 * @returns The legal version configuration
 */
export function getLegalVersion(): LegalVersionConfig {
  try {
    // Path to legal-version.json relative to this file
    // After compilation, this file is at: packages/shared/dist/cjs/constants/legal.js
    // legal-version.json is at: legal-version.json (repo root)
    // Need to go up 6 levels: constants -> cjs -> dist -> shared -> packages -> root
    const configPath = join(__dirname, '../../../../../legal-version.json');
    const configContent = readFileSync(configPath, 'utf-8');
    return JSON.parse(configContent) as LegalVersionConfig;
  } catch (error: unknown) {
    // Fallback to a default version if file can't be read
    console.error('Failed to read legal-version.json:', error);
    return {
      version: '1.0.0',
      lastUpdated: '2026-01-18',
      description: 'Legal terms version',
    };
  }
}

/**
 * Get just the version string (e.g., "1.0.0")
 *
 * This is a convenience function for cases where only the version string is needed.
 *
 * @returns The legal terms version string
 */
export function getCurrentLegalVersion(): string {
  return getLegalVersion().version;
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
  return storedVersion === getCurrentLegalVersion();
}

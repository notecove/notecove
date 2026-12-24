/**
 * Storage Directory Version Management Types
 *
 * Types and constants for SD format version checking.
 */

/**
 * SD format version written for plain (unencrypted) storage directories
 */
export const CURRENT_SD_VERSION = 1;

/**
 * SD format version of encrypted storage directories. Clients that only know
 * version 1 refuse these as too-new, so they never write plaintext into one.
 */
export const ENCRYPTED_SD_VERSION = 2;

/**
 * File names for version management
 */
export const VERSION_FILE = 'SD_VERSION';
export const LOCK_FILE = '.migration-lock';
export const KEYINFO_FILE = 'keys/KEYINFO';

/**
 * SD version check result types
 */
export type VersionCheckResult =
  | { compatible: true; version: number }
  | {
      compatible: false;
      reason: 'too-new' | 'too-old' | 'locked' | 'waiting-for-keys';
      sdVersion?: number;
      /** Highest version this client supports */
      appVersion: number;
    };

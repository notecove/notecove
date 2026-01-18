/**
 * Legal documents configuration
 *
 * Provides environment-aware URLs for Terms of Service and Privacy Policy
 */

import { app } from 'electron';

export interface LegalUrls {
  termsOfService: string;
  privacyPolicy: string;
}

/**
 * Get legal document URLs
 *
 * Always returns production URLs to the authoritative legal documents
 * at https://notecove.io
 */
export function getLegalUrls(): LegalUrls {
  return {
    termsOfService: 'https://notecove.io/termsofservice.html',
    privacyPolicy: 'https://notecove.io/privacypolicy.html',
  };
}

/**
 * Log a legal-related event for debugging
 *
 * @param message - The message to log
 * @param data - Optional data to include
 */
export function logLegal(message: string, data?: unknown): void {
  const timestamp = new Date().toISOString();
  if (data) {
    console.log(`[Legal ${timestamp}] ${message}`, data);
  } else {
    console.log(`[Legal ${timestamp}] ${message}`);
  }
}

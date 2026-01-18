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
 * Get legal document URLs based on environment
 *
 * - Production: https://notecove.io
 * - Development: http://localhost:5173 (VitePress dev server)
 */
export function getLegalUrls(): LegalUrls {
  const isDev = !app.isPackaged;

  if (isDev) {
    return {
      termsOfService: 'http://localhost:5173/termsofservice.html',
      privacyPolicy: 'http://localhost:5173/privacypolicy.html',
    };
  }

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

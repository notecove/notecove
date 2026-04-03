/**
 * Feature flags for NoteCove
 *
 * Feature flags control visibility of experimental or optional features.
 * When a feature is flagged off, it's hidden entirely from the UI
 * (menus, settings tabs, keyboard shortcuts).
 */

/**
 * Available feature flags
 */
export enum FeatureFlag {}

/**
 * Feature flag configuration - maps flags to their enabled state
 */
export type FeatureFlagConfig = {
  [K in FeatureFlag]: boolean;
};

/**
 * Default values for all feature flags.
 * These can be overridden by user preferences stored in config.
 */
export const DEFAULT_FEATURE_FLAGS: FeatureFlagConfig = {} as FeatureFlagConfig;

/**
 * Human-readable metadata for each feature flag
 */
export interface FeatureFlagMetadata {
  name: string;
  description: string;
  requiresRestart: boolean;
}

/**
 * Metadata for all feature flags
 */
export const FEATURE_FLAG_METADATA: Record<FeatureFlag, FeatureFlagMetadata> = {} as Record<
  FeatureFlag,
  FeatureFlagMetadata
>;

/**
 * Get all feature flag names
 */
export function getAllFeatureFlags(): FeatureFlag[] {
  return [];
}

/**
 * Check if a string is a valid feature flag
 */
export function isValidFeatureFlag(_flag: string): boolean {
  return false;
}

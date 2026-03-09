/**
 * Wizard Types
 *
 * Shared types for the onboarding wizard components.
 */

import type { ProfileMode } from '@notecove/shared';

/** Wizard step identifiers */
export type WizardStep =
  | 'profileName'
  | 'modeSelection'
  | 'storageConfig'
  | 'userSettings'
  | 'confirmation';

/** Cloud storage provider information */
export interface CloudProvider {
  name: string;
  path: string;
}

/** Wizard state containing all collected data */
export interface WizardState {
  /** Profile name entered by user */
  profileName: string;
  /** Selected profile mode */
  mode: ProfileMode | null;
  /** Storage path (for cloud/custom modes) */
  storagePath: string | null;
  /** Selected cloud provider name (for cloud mode) */
  cloudProvider: string | null;
  /** Username (optional) */
  username: string;
  /** Handle (optional) */
  handle: string;
  /** Detected cloud providers */
  availableCloudProviders: CloudProvider[];
  /** Default storage path used as starting directory for custom mode file picker */
  defaultStoragePath: string;
  /** Custom SD folder name (for custom mode — combined with storagePath as parent) */
  customSdName: string;
  /** Base path where all profile storage directories live (e.g. ~/Library/Application Support/NoteCove/profiles on macOS) */
  profilesBasePath: string;
  /** Path of the detected existing SD, or null if no existing SD detected (custom mode) */
  existingSdPath: string | null;
}

/** Props for step components */
export interface StepProps {
  state: WizardState;
  onStateChange: (updates: Partial<WizardState>) => void;
  onNext: () => void;
  onBack: () => void;
  onCancel: () => void;
}

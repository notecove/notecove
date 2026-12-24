/**
 * Wizard Types
 *
 * Shared types for the onboarding wizard components.
 */

import { ENCRYPTION_BETA, type ProfileMode } from '@notecove/shared';

/** Wizard step identifiers */
export type WizardStep =
  'profileName' | 'modeSelection' | 'storageConfig' | 'userSettings' | 'confirmation';

/** Cloud storage provider information */
export interface CloudProvider {
  name: string;
  path: string;
}

/** Encryption choices for the first storage directory */
export interface WizardEncryption {
  enabled: boolean;
  passphrase: string;
  confirm: string;
  mode: 'passwordless' | 'password';
  localPassword: string;
  /** The user acknowledged the encryption beta warning (GH #49) */
  betaAcknowledged: boolean;
}

export const MIN_PASSPHRASE_LENGTH = 8;

export const emptyWizardEncryption = (): WizardEncryption => ({
  enabled: false,
  passphrase: '',
  confirm: '',
  mode: 'passwordless',
  localPassword: '',
  betaAcknowledged: false,
});

/** True when encryption is off, or fully and consistently filled in and the beta warning acknowledged */
export const isWizardEncryptionValid = (e: WizardEncryption): boolean =>
  !e.enabled ||
  ((!ENCRYPTION_BETA || e.betaAcknowledged) &&
    e.passphrase.length >= MIN_PASSPHRASE_LENGTH &&
    e.passphrase === e.confirm &&
    (e.mode === 'passwordless' || e.localPassword.length > 0));

/** Secret + device-unlock choice for joining an existing encrypted storage directory */
export interface WizardAttach {
  useRecoveryKey: boolean;
  secret: string;
  mode: 'passwordless' | 'password';
  localPassword: string;
}

export const emptyWizardAttach = (): WizardAttach => ({
  useRecoveryKey: false,
  secret: '',
  mode: 'passwordless',
  localPassword: '',
});

export const isWizardAttachValid = (a: WizardAttach): boolean =>
  a.secret.trim().length > 0 && (a.mode === 'passwordless' || a.localPassword.length > 0);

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
  /** Create the storage directory encrypted */
  encryption: WizardEncryption;
  /** False when this device has no system keyring, so automatic unlock can't be offered (default true) */
  passwordlessAvailable?: boolean;
  /** Set when the existing storage directory is encrypted (it then needs a secret) */
  existingSdEncrypted?: { keysPresent: boolean } | null;
  /** The secret for joining an existing encrypted storage directory */
  attach?: WizardAttach;
}

/** Props for step components */
export interface StepProps {
  state: WizardState;
  onStateChange: (updates: Partial<WizardState>) => void;
  onNext: () => void;
  onBack: () => void;
  onCancel: () => void;
}

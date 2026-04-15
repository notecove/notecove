import * as keytar from 'keytar';
import { EntitlementValidator, Feature } from '@notecove/shared';
import type { LicensePayload } from '@notecove/shared';

const KEYCHAIN_SERVICE = 'notecove';
const KEYCHAIN_ACCOUNT = 'license';

export interface LicenseStatus {
  active: boolean;
  email?: string;
  features?: string[];
  licenseType?: string;
  expiresAt?: number | null;
}

export class DesktopEntitlementService {
  private publicKeyJwk: JsonWebKey;
  private devMode: boolean;
  private cachedPayload: LicensePayload | null = null;

  constructor(publicKeyJwk: JsonWebKey, opts: { devMode?: boolean } = {}) {
    this.publicKeyJwk = publicKeyJwk;
    this.devMode = opts.devMode ?? false;
  }

  async initialize(): Promise<void> {
    if (this.devMode) {
      return;
    }

    const jwt = await this.loadJwt();
    if (!jwt) {
      return;
    }

    const result = await EntitlementValidator.validateLicense(jwt, this.publicKeyJwk, {});
    if (result.valid && result.payload) {
      this.cachedPayload = result.payload;
    }
  }

  isFeatureEntitled(feature: Feature): boolean {
    if (this.devMode) {
      return true;
    }
    if (!this.cachedPayload) {
      return false;
    }
    return EntitlementValidator.isFeatureEntitled(this.cachedPayload, feature);
  }

  async activate(jwt: string): Promise<void> {
    const result = await EntitlementValidator.validateLicense(jwt, this.publicKeyJwk, {});
    if (!result.valid) {
      throw new Error(result.reason);
    }
    await keytar.setPassword(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT, jwt);
    this.cachedPayload = result.payload;
  }

  async deactivate(): Promise<void> {
    await keytar.deletePassword(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT);
    this.cachedPayload = null;
  }

  getLicenseStatus(): LicenseStatus {
    if (!this.cachedPayload) {
      return { active: false };
    }
    return {
      active: true,
      email: this.cachedPayload.email,
      features: this.cachedPayload.features,
      licenseType: this.cachedPayload.licenseType,
      expiresAt: this.cachedPayload.expiresAt,
    };
  }

  private async loadJwt(): Promise<string | null> {
    const envJwt = process.env['NOTECOVE_LICENSE_KEY'];
    if (envJwt) {
      return envJwt;
    }

    return await keytar.getPassword(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT);
  }
}

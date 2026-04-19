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
    const jwt = await this.loadJwt();
    if (!jwt) {
      return;
    }

    if (this.devMode) {
      // In dev mode, decode without signature validation — features are always entitled anyway.
      try {
        const parts = jwt.split('.');
        if (parts.length === 3) {
          const payloadJson = Buffer.from(parts[1]!, 'base64url').toString('utf-8');
          this.cachedPayload = JSON.parse(payloadJson) as LicensePayload;
        }
      } catch {
        // Ignore malformed JWT in dev mode
      }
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
    if (this.devMode) {
      // In dev mode skip signature verification — just decode the claims so the
      // UI can display them. All features are granted regardless of payload.
      let payload: LicensePayload;
      try {
        const parts = jwt.split('.');
        if (parts.length !== 3) throw new Error('Expected 3 JWT parts');
        const payloadJson = Buffer.from(parts[1]!, 'base64url').toString('utf-8');
        payload = JSON.parse(payloadJson) as LicensePayload;
      } catch {
        throw new Error('Malformed JWT');
      }
      // Save to keytar so the license status persists across restarts.
      await keytar.setPassword(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT, jwt);
      this.cachedPayload = payload;
      return;
    }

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

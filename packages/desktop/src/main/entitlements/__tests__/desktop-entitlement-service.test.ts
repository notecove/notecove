/**
 * DesktopEntitlementService Tests
 *
 * Covers dev mode bypass behavior, including that activate() works without
 * a real signing key in dev mode (it decodes claims without verifying the signature).
 */

import { DesktopEntitlementService } from '../desktop-entitlement-service';
import { Feature } from '@notecove/shared';

// ---------------------------------------------------------------------------
// Mock keytar so tests don't touch the real keychain
// ---------------------------------------------------------------------------

jest.mock('keytar', () => ({
  getPassword: jest.fn().mockResolvedValue(null),
  setPassword: jest.fn().mockResolvedValue(undefined),
  deletePassword: jest.fn().mockResolvedValue(undefined),
}));

import * as keytar from 'keytar';
const mockKeytar = keytar as jest.Mocked<typeof keytar>;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a minimal (unsigned) JWT with the given payload for dev-mode tests. */
function makeFakeJwt(payload: object): string {
  const header = Buffer.from(JSON.stringify({ alg: 'EdDSA', kid: 'test' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.fakesignature`;
}

const SAMPLE_PAYLOAD = {
  sub: 'drew@example.com-1234567890',
  email: 'drew@example.com',
  features: [Feature.BIBTEX],
  licenseType: 'one_time',
  issuedAt: 1700000000,
  expiresAt: null,
  iat: 1700000000,
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('DesktopEntitlementService — dev mode', () => {
  let service: DesktopEntitlementService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockKeytar.getPassword.mockResolvedValue(null);
    service = new DesktopEntitlementService({} as JsonWebKey, { devMode: true });
  });

  it('grants all features without a license in dev mode', () => {
    expect(service.isFeatureEntitled(Feature.BIBTEX)).toBe(true);
  });

  it('activate() succeeds with an unsigned JWT in dev mode', async () => {
    const jwt = makeFakeJwt(SAMPLE_PAYLOAD);
    await expect(service.activate(jwt)).resolves.not.toThrow();
  });

  it('activate() in dev mode stores claims for display in getLicenseStatus()', async () => {
    const jwt = makeFakeJwt(SAMPLE_PAYLOAD);
    await service.activate(jwt);

    const status = service.getLicenseStatus();
    expect(status.active).toBe(true);
    expect(status.email).toBe('drew@example.com');
    expect(status.features).toContain(Feature.BIBTEX);
  });

  it('activate() in dev mode throws on a malformed JWT', async () => {
    await expect(service.activate('not-a-jwt')).rejects.toThrow(/malformed/i);
  });

  it('activate() in dev mode saves to keytar for persistence', async () => {
    const jwt = makeFakeJwt(SAMPLE_PAYLOAD);
    await service.activate(jwt);
    expect(mockKeytar.setPassword).toHaveBeenCalledWith('notecove', 'license', jwt);
  });

  it('initialize() in dev mode loads cached payload from keytar', async () => {
    const jwt = makeFakeJwt(SAMPLE_PAYLOAD);
    mockKeytar.getPassword.mockResolvedValue(jwt);
    await service.initialize();
    const status = service.getLicenseStatus();
    expect(status.active).toBe(true);
    expect(status.email).toBe('drew@example.com');
  });

  it('initialize() in dev mode handles missing keytar entry gracefully', async () => {
    mockKeytar.getPassword.mockResolvedValue(null);
    await service.initialize();
    // No payload loaded, but features still entitled
    expect(service.getLicenseStatus().active).toBe(false);
    expect(service.isFeatureEntitled(Feature.BIBTEX)).toBe(true);
  });

  it('deactivate() in dev mode clears cached payload', async () => {
    const jwt = makeFakeJwt(SAMPLE_PAYLOAD);
    await service.activate(jwt);
    await service.deactivate();

    // isFeatureEntitled still true (devMode), but getLicenseStatus shows inactive
    expect(service.getLicenseStatus().active).toBe(false);
  });
});

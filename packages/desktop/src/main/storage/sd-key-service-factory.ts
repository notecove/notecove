/**
 * Builds the SdKeyService for a profile. Shared by app startup and the profile picker so the
 * key cache location and registry wiring can't drift apart.
 */

import { join } from 'path';
// Not a top-level value import: see cli-server.ts's import-comment for why a top-level
// `import ... from 'electron'` crashes the packaged headless daemon at module load.
// createSdKeyService is only reachable via the GUI profile-creation flow (the headless
// daemon uses HeadlessSdKeyService instead) — `app`/`safeStorage` are required lazily below.
import type { FileSystemAdapter } from '@notecove/shared';
import { NodeCryptoProvider } from '@shared/crypto/node-crypto-provider';
import { getSdKeyRegistry } from './sd-file-system';
import { SdKeyService } from './sd-key-service';

export function createSdKeyService(opts: {
  profileId: string;
  sdFs: FileSystemAdapter;
}): SdKeyService {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { app, safeStorage } = require('electron') as typeof import('electron');
  return new SdKeyService({
    crypto: new NodeCryptoProvider(),
    registry: getSdKeyRegistry(),
    safeStorage,
    cacheDir: join(app.getPath('userData'), 'profiles', opts.profileId, 'sd-keys'),
    sdFs: opts.sdFs,
  });
}

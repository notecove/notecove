/**
 * Ensures a named profile exists in the remote headless daemon's profiles.json before
 * the service is enabled. Without this, `selectHeadlessProfile`
 * (packages/desktop/src/main/headless-profile-selection.ts) throws on every fresh
 * install: a service-managed daemon start has no TTY, so a profile that doesn't exist
 * yet has no interactive fallback — the daemon exits immediately and systemd
 * (Restart=on-failure) or launchd (KeepAlive=true) just restarts it forever.
 *
 * Reads and writes `{dataDir}/profiles.json` directly — the same path and shape
 * `ProfileStorage` (constructed with `appDataDir = dataDir`, see daemon-main.ts) uses —
 * rather than running any code on the remote. Never touches profiles already there.
 */
import { createEmptyProfilesConfig, createProfile, type ProfilesConfig } from '@notecove/shared';

import { sshExec } from '../lib/remote-cli-provision.js';

function parseProfilesConfig(raw: string): ProfilesConfig {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'MISSING') return createEmptyProfilesConfig();
  try {
    return JSON.parse(trimmed) as ProfilesConfig;
  } catch {
    return createEmptyProfilesConfig();
  }
}

export async function ensureRemoteProfileExists(
  sshHost: string,
  extraSSHOpts: string[],
  dataDir: string,
  profileName: string
): Promise<void> {
  const remotePath = `${dataDir}/profiles.json`;
  const raw = await sshExec(sshHost, extraSSHOpts, `cat ${remotePath} 2>/dev/null || echo MISSING`);
  const config = parseProfilesConfig(raw);

  if (config.profiles.some((p) => p.name === profileName)) {
    return;
  }

  config.profiles.push(createProfile(profileName, false));

  // Base64 round trip (not a heredoc) so the JSON's own quotes and newlines never have
  // to survive the remote shell's parsing of a single ssh argv string.
  const b64 = Buffer.from(JSON.stringify(config, null, 2), 'utf-8').toString('base64');
  await sshExec(
    sshHost,
    extraSSHOpts,
    `mkdir -p ${dataDir} && printf '%s' '${b64}' | base64 -d > ${remotePath}`
  );
}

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
 *
 * Resolves and returns the profile's *name* — the daemon's own `--profile` runtime flag
 * only understands names (`selectHeadlessProfile` looks up `config.profiles.find((p) =>
 * p.name === profileName)`, never by id), so that name is what gets baked into the
 * generated systemd unit / launchd plist.
 */
import { createEmptyProfilesConfig, createProfile, type ProfilesConfig } from '@notecove/shared';

import { sshExec } from '../lib/remote-cli-provision.js';

/** Target an existing profile by id (hard error if missing), or a profile by name (created if missing, with a warning if other profiles already exist and none match). */
export type ProfileTarget = { name: string } | { id: string };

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
  target: ProfileTarget,
  onWarning?: (message: string) => void
): Promise<string> {
  const remotePath = `${dataDir}/profiles.json`;
  const raw = await sshExec(sshHost, extraSSHOpts, `cat ${remotePath} 2>/dev/null || echo MISSING`);
  const config = parseProfilesConfig(raw);

  if ('id' in target) {
    const match = config.profiles.find((p) => p.id === target.id);
    if (!match) {
      const existing = config.profiles.map((p) => `${p.name} (${p.id})`).join(', ');
      throw new Error(
        `No profile with id '${target.id}' found on the remote` +
          (existing ? ` (existing profiles: ${existing})` : ' (no profiles exist there yet)') +
          '.'
      );
    }
    return match.name;
  }

  const profileName = target.name;

  if (config.profiles.some((p) => p.name === profileName)) {
    return profileName;
  }

  if (config.profiles.length > 0) {
    const existingNames = config.profiles.map((p) => p.name).join(', ');
    const warning = `Profile '${profileName}' not found among existing profiles [${existingNames}]; creating a new profile '${profileName}'. If you meant to target an existing profile, use --profile-id.`;
    console.warn(warning);
    onWarning?.(warning);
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

  return profileName;
}

import type { Profile, ProfileMode, ProfileStorage } from '@notecove/shared';

/**
 * Result of the text-based (stdin/stdout) prompt used when no `--profile` flag
 * was given and a TTY is attached. `select` picks an existing profile by id;
 * `create` asks for a brand-new profile with the given name.
 */
export type HeadlessProfilePromptResult =
  { kind: 'select'; profileId: string } | { kind: 'create'; name: string };

export interface HeadlessProfileSelectionDeps {
  profileStorage: ProfileStorage;
  /** Whether a TTY is attached to this process (service-managed starts have none). */
  isTTY: boolean;
  stderr: (line: string) => void;
  /** Runs the interactive list/select/create prompt. Only called when isTTY is true. */
  promptForProfile: (profiles: Profile[]) => Promise<HeadlessProfilePromptResult>;
}

export interface HeadlessProfileSelectionResult {
  profileId: string;
  profileName: string;
  profileMode: ProfileMode;
}

/**
 * Thrown for every profile-selection failure in the headless daemon. There is no
 * window to show a dialog in, so callers are expected to print `message` to
 * stderr and exit non-zero rather than falling through to any GUI picker.
 */
export class HeadlessProfileSelectionError extends Error {}

function toResult(profile: Profile): HeadlessProfileSelectionResult {
  return {
    profileId: profile.id,
    profileName: profile.name,
    profileMode: profile.mode ?? 'local',
  };
}

/**
 * Resolves which profile the headless daemon should use, with no Electron
 * dependency and no GUI fallback. See `app-profile.ts` for the desktop-app
 * equivalent this intentionally does not reuse: that module's dev/prod-mismatch
 * and profile-lock dialogs assume a window can be shown, which the daemon has none of.
 */
export async function selectHeadlessProfile(
  profileName: string | undefined,
  deps: HeadlessProfileSelectionDeps
): Promise<HeadlessProfileSelectionResult> {
  const config = await deps.profileStorage.loadProfiles();

  if (profileName !== undefined) {
    const profile = config.profiles.find((p) => p.name === profileName);
    if (!profile) {
      const available =
        config.profiles.length > 0 ? config.profiles.map((p) => p.name).join(', ') : '(none)';
      throw new HeadlessProfileSelectionError(
        `Profile "${profileName}" not found. Available profiles: ${available}`
      );
    }
    await deps.profileStorage.updateLastUsed(profile.id);
    return toResult(profile);
  }

  if (config.defaultProfileId) {
    const defaultProfile = config.profiles.find((p) => p.id === config.defaultProfileId);
    if (defaultProfile) {
      await deps.profileStorage.updateLastUsed(defaultProfile.id);
      return toResult(defaultProfile);
    }
  }

  if (!deps.isTTY) {
    throw new HeadlessProfileSelectionError(
      'No profile specified and no stored default profile. Pass --profile <name>, ' +
        'or run interactively once (with a TTY attached) to choose a default.'
    );
  }

  const promptResult = await deps.promptForProfile(config.profiles);
  const chosen =
    promptResult.kind === 'create'
      ? await deps.profileStorage.createProfile(promptResult.name, false)
      : config.profiles.find((p) => p.id === promptResult.profileId);

  if (!chosen) {
    throw new HeadlessProfileSelectionError(
      `Selected profile id "${promptResult.kind === 'select' ? promptResult.profileId : ''}" does not exist.`
    );
  }

  const latestConfig = await deps.profileStorage.loadProfiles();
  latestConfig.defaultProfileId = chosen.id;
  latestConfig.skipPicker = true;
  await deps.profileStorage.saveProfiles(latestConfig);
  await deps.profileStorage.updateLastUsed(chosen.id);

  return toResult(chosen);
}

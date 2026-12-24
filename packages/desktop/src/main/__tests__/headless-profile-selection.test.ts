/**
 * @jest-environment node
 */
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { ProfileStorage } from '@notecove/shared';
import { NodeFileSystemAdapter } from '../storage/node-fs-adapter';
import {
  selectHeadlessProfile,
  HeadlessProfileSelectionError,
  type HeadlessProfilePromptResult,
} from '../headless-profile-selection';

describe('selectHeadlessProfile', () => {
  let root: string;
  let storage: ProfileStorage;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'nc-headless-profile-'));
    storage = new ProfileStorage(new NodeFileSystemAdapter(), root);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('selects the named profile when --profile matches an existing profile', async () => {
    const profile = await storage.createProfile('Work', false);
    const stderr = jest.fn();
    const promptForProfile = jest.fn();

    const result = await selectHeadlessProfile('Work', {
      profileStorage: storage,
      isTTY: false,
      stderr,
      promptForProfile,
    });

    expect(result).toEqual({
      profileId: profile.id,
      profileName: 'Work',
      profileMode: 'local',
    });
    expect(promptForProfile).not.toHaveBeenCalled();

    const reloaded = await storage.loadProfiles();
    const reloadedProfile = reloaded.profiles.find((p) => p.id === profile.id);
    expect(reloadedProfile?.lastUsed).toBeGreaterThanOrEqual(profile.lastUsed);
  });

  it('throws with the list of available profile names when --profile does not match', async () => {
    await storage.createProfile('Work', false);
    await storage.createProfile('Personal', false);
    const promptForProfile = jest.fn();

    await expect(
      selectHeadlessProfile('Nonexistent', {
        profileStorage: storage,
        isTTY: false,
        stderr: jest.fn(),
        promptForProfile,
      })
    ).rejects.toThrow(HeadlessProfileSelectionError);

    await expect(
      selectHeadlessProfile('Nonexistent', {
        profileStorage: storage,
        isTTY: false,
        stderr: jest.fn(),
        promptForProfile,
      })
    ).rejects.toThrow(/Work.*Personal|Personal.*Work/);

    expect(promptForProfile).not.toHaveBeenCalled();
  });

  it('auto-selects the stored default profile when --profile is omitted and no TTY is attached', async () => {
    const profile = await storage.createProfile('Work', false);
    const config = await storage.loadProfiles();
    config.defaultProfileId = profile.id;
    config.skipPicker = true;
    await storage.saveProfiles(config);
    const promptForProfile = jest.fn();

    const result = await selectHeadlessProfile(undefined, {
      profileStorage: storage,
      isTTY: false,
      stderr: jest.fn(),
      promptForProfile,
    });

    expect(result.profileId).toBe(profile.id);
    expect(promptForProfile).not.toHaveBeenCalled();
  });

  it('fails fast with a clear error when --profile is omitted, no default is stored, and no TTY is attached', async () => {
    const promptForProfile = jest.fn();

    await expect(
      selectHeadlessProfile(undefined, {
        profileStorage: storage,
        isTTY: false,
        stderr: jest.fn(),
        promptForProfile,
      })
    ).rejects.toThrow(HeadlessProfileSelectionError);

    expect(promptForProfile).not.toHaveBeenCalled();
  });

  it('runs the interactive prompt when --profile is omitted, no default is stored, and a TTY is attached, then persists the selection as the new default', async () => {
    const profile = await storage.createProfile('Work', false);
    const promptForProfile = jest.fn(async (): Promise<HeadlessProfilePromptResult> => ({
      kind: 'select',
      profileId: profile.id,
    }));

    const result = await selectHeadlessProfile(undefined, {
      profileStorage: storage,
      isTTY: true,
      stderr: jest.fn(),
      promptForProfile,
    });

    expect(result.profileId).toBe(profile.id);
    expect(promptForProfile).toHaveBeenCalledWith([expect.objectContaining({ id: profile.id })]);

    const reloaded = await storage.loadProfiles();
    expect(reloaded.defaultProfileId).toBe(profile.id);
    expect(reloaded.skipPicker).toBe(true);
  });

  it('creates a new profile when the interactive prompt requests one, and persists it as the new default', async () => {
    const promptForProfile = jest.fn(async (): Promise<HeadlessProfilePromptResult> => ({
      kind: 'create',
      name: 'New Headless Profile',
    }));

    const result = await selectHeadlessProfile(undefined, {
      profileStorage: storage,
      isTTY: true,
      stderr: jest.fn(),
      promptForProfile,
    });

    expect(result.profileName).toBe('New Headless Profile');

    const reloaded = await storage.loadProfiles();
    expect(reloaded.defaultProfileId).toBe(result.profileId);
    expect(reloaded.skipPicker).toBe(true);
    expect(reloaded.profiles.map((p) => p.name)).toContain('New Headless Profile');
  });

  it('throws when the interactive prompt selects a profile id that does not exist', async () => {
    const promptForProfile = jest.fn(async (): Promise<HeadlessProfilePromptResult> => ({
      kind: 'select',
      profileId: 'does-not-exist',
    }));

    await expect(
      selectHeadlessProfile(undefined, {
        profileStorage: storage,
        isTTY: true,
        stderr: jest.fn(),
        promptForProfile,
      })
    ).rejects.toThrow(HeadlessProfileSelectionError);
  });
});

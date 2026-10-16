/**
 * StepStorageConfig Tests
 *
 * Tests for the storage configuration step component.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { StepStorageConfig } from '../StepStorageConfig';
import type { StepProps } from '../types';
import {
  setWindowProfilePickerAPI,
  clearWindowProfilePickerAPI,
} from '../../../src/__tests__/test-utils';

describe('StepStorageConfig', () => {
  const defaultStoragePath = '/Users/test/Documents/NoteCove';
  const profilesBasePath = '/Users/test/Library/Application Support/NoteCove/profiles';

  const createState = (
    mode: 'local' | 'cloud' | 'paranoid' | 'custom',
    extras: Partial<StepProps['state']> = {}
  ): StepProps['state'] => ({
    profileName: 'Test Profile',
    mode,
    storagePath: null,
    cloudProvider: null,
    username: '',
    handle: '',
    availableCloudProviders: [
      { name: 'iCloudDrive', path: '/Users/test/Library/Mobile Documents' },
      { name: 'Dropbox', path: '/Users/test/Dropbox' },
    ],
    defaultStoragePath,
    customSdName: '',
    profilesBasePath,
    existingSdPath: null,
    encryption: {
      enabled: false,
      passphrase: '',
      confirm: '',
      mode: 'passwordless',
      localPassword: '',
      betaAcknowledged: false,
    },
    ...extras,
  });

  const createProps = (overrides: Partial<StepProps> = {}): StepProps => ({
    state: createState('local'),
    onStateChange: jest.fn(),
    onNext: jest.fn(),
    onBack: jest.fn(),
    onCancel: jest.fn(),
    ...overrides,
  });

  beforeEach(() => {
    // Mock window.profilePickerAPI
    setWindowProfilePickerAPI({
      selectStoragePath: jest.fn().mockResolvedValue('/custom/path'),
      checkExistingSd: jest.fn().mockResolvedValue(false),
    });
  });

  afterEach(() => {
    clearWindowProfilePickerAPI();
  });

  describe('Local mode', () => {
    it('should show Local Storage title and display the profile storage path', () => {
      const props = createProps({ state: createState('local') });
      render(<StepStorageConfig {...props} />);

      expect(screen.getByText('Local Storage')).toBeInTheDocument();
      // Should NOT show the old Documents/NoteCove path
      expect(screen.queryByText(defaultStoragePath)).not.toBeInTheDocument();
      // Should show the profile-relative path template
      expect(screen.getByText(`${profilesBasePath}/<profile-id>/storage`)).toBeInTheDocument();
    });

    it('should enable Next button for local mode (always valid)', () => {
      const props = createProps({ state: createState('local') });
      render(<StepStorageConfig {...props} />);

      const nextButton = screen.getByText('Next');
      expect(nextButton).not.toBeDisabled();
    });

    it('should show info box about storage', () => {
      const props = createProps({ state: createState('local') });
      render(<StepStorageConfig {...props} />);

      expect(
        screen.getByText(/Your notes will be stored securely in the profile/i)
      ).toBeInTheDocument();
    });
  });

  describe('Paranoid mode', () => {
    it('should show secure storage title for paranoid mode', () => {
      const props = createProps({ state: createState('paranoid') });
      render(<StepStorageConfig {...props} />);

      expect(screen.getByText('Secure Storage')).toBeInTheDocument();
    });

    it('should show paranoid mode warning', () => {
      const props = createProps({ state: createState('paranoid') });
      render(<StepStorageConfig {...props} />);

      expect(screen.getByText(/Paranoid Mode:/i)).toBeInTheDocument();
      expect(
        screen.getByText(/will not fetch link previews or make any network requests/i)
      ).toBeInTheDocument();
    });

    it('should enable Next button for paranoid mode (always valid)', () => {
      const props = createProps({ state: createState('paranoid') });
      render(<StepStorageConfig {...props} />);

      const nextButton = screen.getByText('Next');
      expect(nextButton).not.toBeDisabled();
    });

    it('should show profile storage path template for paranoid mode', () => {
      const props = createProps({ state: createState('paranoid') });
      render(<StepStorageConfig {...props} />);

      expect(screen.getByText(`${profilesBasePath}/<profile-id>/storage`)).toBeInTheDocument();
    });
  });

  describe('Cloud mode', () => {
    it('should show cloud provider selection for cloud mode', () => {
      const props = createProps({ state: createState('cloud') });
      render(<StepStorageConfig {...props} />);

      expect(screen.getByText('Cloud Storage')).toBeInTheDocument();
      expect(screen.getByText('Select Cloud Storage Provider')).toBeInTheDocument();
    });

    it('should show available cloud providers', () => {
      const props = createProps({ state: createState('cloud') });
      render(<StepStorageConfig {...props} />);

      expect(screen.getByText('iCloudDrive')).toBeInTheDocument();
      expect(screen.getByText('Dropbox')).toBeInTheDocument();
    });

    it('should call onStateChange when selecting a cloud provider', () => {
      const onStateChange = jest.fn();
      const props = createProps({ state: createState('cloud'), onStateChange });
      render(<StepStorageConfig {...props} />);

      const icloudOption = screen.getByText('iCloudDrive').closest('div');
      fireEvent.click(icloudOption!);

      expect(onStateChange).toHaveBeenCalledWith({
        cloudProvider: 'iCloudDrive',
        storagePath: '/Users/test/Library/Mobile Documents',
      });
    });

    it('should disable Next button when no cloud provider selected', () => {
      const props = createProps({
        state: createState('cloud', { cloudProvider: null, storagePath: null }),
      });
      render(<StepStorageConfig {...props} />);

      const nextButton = screen.getByText('Next');
      expect(nextButton).toBeDisabled();
    });

    it('should enable Next button when cloud provider is selected', () => {
      const props = createProps({
        state: createState('cloud', {
          cloudProvider: 'Dropbox',
          storagePath: '/Users/test/Dropbox',
        }),
      });
      render(<StepStorageConfig {...props} />);

      const nextButton = screen.getByText('Next');
      expect(nextButton).not.toBeDisabled();
    });

    it('should show NoteCove folder path when provider is selected', () => {
      const props = createProps({
        state: createState('cloud', {
          cloudProvider: 'Dropbox',
          storagePath: '/Users/test/Dropbox',
        }),
      });
      render(<StepStorageConfig {...props} />);

      expect(screen.getByText('/Users/test/Dropbox/NoteCove')).toBeInTheDocument();
    });
  });

  describe('Custom mode', () => {
    it('should show custom storage title', () => {
      const props = createProps({ state: createState('custom') });
      render(<StepStorageConfig {...props} />);

      expect(screen.getByText('Custom Storage')).toBeInTheDocument();
    });

    it('should show "No location selected" when no path is set', () => {
      const props = createProps({ state: createState('custom', { storagePath: null }) });
      render(<StepStorageConfig {...props} />);

      expect(screen.getByText('No location selected')).toBeInTheDocument();
    });

    it('should show Browse button for parent location', () => {
      const props = createProps({ state: createState('custom') });
      render(<StepStorageConfig {...props} />);

      expect(screen.getByText('Browse...')).toBeInTheDocument();
    });

    it('should call selectStoragePath when Browse is clicked', async () => {
      const onStateChange = jest.fn();
      const mockSelectPath = jest.fn().mockResolvedValue('/custom/selected/path');
      const mockCheckExistingSd = jest.fn().mockResolvedValue(false);
      setWindowProfilePickerAPI({
        selectStoragePath: mockSelectPath,
        checkExistingSd: mockCheckExistingSd,
      });

      const props = createProps({ state: createState('custom'), onStateChange });
      render(<StepStorageConfig {...props} />);

      const browseButton = screen.getByText('Browse...');
      fireEvent.click(browseButton);

      await waitFor(() => {
        expect(mockSelectPath).toHaveBeenCalledWith(defaultStoragePath);
      });

      await waitFor(() => {
        expect(onStateChange).toHaveBeenCalledWith({
          storagePath: '/custom/selected/path',
          existingSdPath: null,
          customSdName: '',
        });
      });
    });

    it('should not call onStateChange if path selection is cancelled', async () => {
      const onStateChange = jest.fn();
      const mockSelectPath = jest.fn().mockResolvedValue(null);
      setWindowProfilePickerAPI({
        selectStoragePath: mockSelectPath,
        checkExistingSd: jest.fn().mockResolvedValue(false),
      });

      const props = createProps({ state: createState('custom'), onStateChange });
      render(<StepStorageConfig {...props} />);

      const browseButton = screen.getByText('Browse...');
      fireEvent.click(browseButton);

      await waitFor(() => {
        expect(mockSelectPath).toHaveBeenCalled();
      });

      expect(onStateChange).not.toHaveBeenCalled();
    });

    it('should disable Next button when no custom path selected', () => {
      const props = createProps({
        state: createState('custom', { storagePath: null }),
      });
      render(<StepStorageConfig {...props} />);

      const nextButton = screen.getByText('Next');
      expect(nextButton).toBeDisabled();
    });

    it('should disable Next when path set but no name', () => {
      const props = createProps({
        state: createState('custom', { storagePath: '/custom/path', customSdName: '' }),
      });
      render(<StepStorageConfig {...props} />);

      const nextButton = screen.getByText('Next');
      expect(nextButton).toBeDisabled();
    });

    it('should enable Next button when both name and path are set', () => {
      const props = createProps({
        state: createState('custom', { storagePath: '/custom/path', customSdName: 'My Notes' }),
      });
      render(<StepStorageConfig {...props} />);

      const nextButton = screen.getByText('Next');
      expect(nextButton).not.toBeDisabled();
    });

    it('should show selected parent path', () => {
      const props = createProps({
        state: createState('custom', { storagePath: '/my/custom/folder' }),
      });
      render(<StepStorageConfig {...props} />);

      expect(screen.getByText('/my/custom/folder')).toBeInTheDocument();
    });

    it('should show name input for SD folder name', () => {
      const props = createProps({ state: createState('custom') });
      render(<StepStorageConfig {...props} />);

      expect(screen.getByPlaceholderText(/e\.g\., Work Notes/i)).toBeInTheDocument();
    });

    it('should call onStateChange with customSdName when name is entered', () => {
      const onStateChange = jest.fn();
      const props = createProps({ state: createState('custom'), onStateChange });
      render(<StepStorageConfig {...props} />);

      const nameInput = screen.getByPlaceholderText(/e\.g\., Work Notes/i);
      fireEvent.change(nameInput, { target: { value: 'My Notes' } });

      expect(onStateChange).toHaveBeenCalledWith({ customSdName: 'My Notes' });
    });

    it('should show preview of constructed path when both name and parent are set', () => {
      const props = createProps({
        state: createState('custom', {
          storagePath: '/Users/test/Dropbox',
          customSdName: 'Work Notes',
        }),
      });
      render(<StepStorageConfig {...props} />);

      expect(
        screen.getByText(/A new folder named "Work Notes" will be created/)
      ).toBeInTheDocument();
    });

    it('should require both customSdName and storagePath to proceed', () => {
      // Only storagePath set — should be disabled
      const props1 = createProps({
        state: createState('custom', { storagePath: '/some/path', customSdName: '' }),
      });
      const { unmount: u1 } = render(<StepStorageConfig {...props1} />);
      expect(screen.getByText('Next')).toBeDisabled();
      u1();

      // Only customSdName set — should be disabled
      const props2 = createProps({
        state: createState('custom', { storagePath: null, customSdName: 'My Notes' }),
      });
      const { unmount: u2 } = render(<StepStorageConfig {...props2} />);
      expect(screen.getByText('Next')).toBeDisabled();
      u2();

      // Both set — should be enabled
      const props3 = createProps({
        state: createState('custom', { storagePath: '/some/path', customSdName: 'My Notes' }),
      });
      render(<StepStorageConfig {...props3} />);
      expect(screen.getByText('Next')).not.toBeDisabled();
    });
  });

  describe('Navigation', () => {
    it('should call onBack when Back button is clicked', () => {
      const onBack = jest.fn();
      const props = createProps({ onBack });
      render(<StepStorageConfig {...props} />);

      const backButton = screen.getByText('Back');
      fireEvent.click(backButton);

      expect(onBack).toHaveBeenCalled();
    });

    it('should call onCancel when Cancel button is clicked', () => {
      const onCancel = jest.fn();
      const props = createProps({ onCancel });
      render(<StepStorageConfig {...props} />);

      const cancelButton = screen.getByText('Cancel');
      fireEvent.click(cancelButton);

      expect(onCancel).toHaveBeenCalled();
    });

    it('should call onNext when Next button is clicked', () => {
      const onNext = jest.fn();
      const props = createProps({
        state: createState('local'),
        onNext,
      });
      render(<StepStorageConfig {...props} />);

      const nextButton = screen.getByText('Next');
      fireEvent.click(nextButton);

      expect(onNext).toHaveBeenCalled();
    });
  });
});

describe('StepStorageConfig encryption', () => {
  const base = (
    mode: 'local' | 'custom',
    extras: Partial<StepProps['state']> = {}
  ): StepProps['state'] => ({
    profileName: 'P',
    mode,
    storagePath: mode === 'custom' ? '/some/where' : null,
    cloudProvider: null,
    username: '',
    handle: '',
    availableCloudProviders: [],
    defaultStoragePath: '/d',
    customSdName: mode === 'custom' ? 'Notes' : '',
    profilesBasePath: '/p',
    existingSdPath: null,
    encryption: {
      enabled: false,
      passphrase: '',
      confirm: '',
      mode: 'passwordless',
      localPassword: '',
      betaAcknowledged: false,
    },
    ...extras,
  });

  beforeEach(() => {
    setWindowProfilePickerAPI({
      selectStoragePath: jest.fn(),
      checkExistingSd: jest.fn().mockResolvedValue(false),
    });
  });
  afterEach(() => {
    clearWindowProfilePickerAPI();
  });

  const props = (state: StepProps['state'], onStateChange = jest.fn()): StepProps => ({
    state,
    onStateChange,
    onNext: jest.fn(),
    onBack: jest.fn(),
    onCancel: jest.fn(),
  });

  it('offers encryption and enables it through state', () => {
    const onStateChange = jest.fn();
    render(<StepStorageConfig {...props(base('local'), onStateChange)} />);
    fireEvent.click(screen.getByLabelText(/encrypt my notes/i));
    expect(onStateChange).toHaveBeenCalledWith({
      encryption: expect.objectContaining({ enabled: true }),
    });
  });

  it('hides passphrase fields until enabled', () => {
    const { rerender } = render(<StepStorageConfig {...props(base('local'))} />);
    expect(screen.queryByLabelText('Passphrase')).toBeNull();
    rerender(
      <StepStorageConfig
        {...props(base('local', { encryption: { ...base('local').encryption, enabled: true } }))}
      />
    );
    expect(screen.getByLabelText('Passphrase')).toBeInTheDocument();
    expect(screen.getByLabelText('Confirm passphrase')).toBeInTheDocument();
  });

  it('blocks Next until the passphrase is valid', () => {
    const enabled = {
      enabled: true,
      passphrase: 'short',
      confirm: 'short',
      mode: 'passwordless' as const,
      localPassword: '',
      betaAcknowledged: false,
    };
    const { rerender } = render(
      <StepStorageConfig {...props(base('local', { encryption: enabled }))} />
    );
    expect(screen.getByText('Next')).toBeDisabled();
    rerender(<StepStorageConfig {...props(base('local', {}))} />);
    expect(screen.getByText('Next')).toBeEnabled();
  });

  it('blocks Next until the beta warning is acknowledged', () => {
    const valid = {
      enabled: true,
      passphrase: 'long enough',
      confirm: 'long enough',
      mode: 'passwordless' as const,
      localPassword: '',
      betaAcknowledged: false,
    };
    const { rerender } = render(
      <StepStorageConfig {...props(base('local', { encryption: valid }))} />
    );
    expect(screen.getByText('Next')).toBeDisabled();
    rerender(
      <StepStorageConfig
        {...props(base('local', { encryption: { ...valid, betaAcknowledged: true } }))}
      />
    );
    expect(screen.getByText('Next')).toBeEnabled();
  });

  it('asks for a local password in password mode', () => {
    const enc = {
      enabled: true,
      passphrase: 'long enough',
      confirm: 'long enough',
      mode: 'password' as const,
      localPassword: '',
      betaAcknowledged: false,
    };
    render(<StepStorageConfig {...props(base('local', { encryption: enc }))} />);
    expect(screen.getByLabelText('Local password')).toBeInTheDocument();
    expect(screen.getByText('Next')).toBeDisabled();
  });

  it('does not offer encryption for an existing storage space', () => {
    render(<StepStorageConfig {...props(base('custom', { existingSdPath: '/some/where' }))} />);
    expect(screen.queryByLabelText(/encrypt my notes/i)).toBeNull();
  });
});

describe('StepStorageConfig existing encrypted storage space', () => {
  const state = (extras: Partial<StepProps['state']> = {}): StepProps['state'] => ({
    profileName: 'P',
    mode: 'custom',
    storagePath: '/some/enc',
    cloudProvider: null,
    username: '',
    handle: '',
    availableCloudProviders: [],
    defaultStoragePath: '/d',
    customSdName: 'Shared',
    profilesBasePath: '/p',
    existingSdPath: '/some/enc',
    encryption: {
      enabled: false,
      passphrase: '',
      confirm: '',
      mode: 'passwordless',
      localPassword: '',
      betaAcknowledged: false,
    },
    ...extras,
  });
  const props = (s: StepProps['state'], onStateChange = jest.fn()): StepProps => ({
    state: s,
    onStateChange,
    onNext: jest.fn(),
    onBack: jest.fn(),
    onCancel: jest.fn(),
  });
  const attach = (extras = {}) => ({
    useRecoveryKey: false,
    secret: '',
    mode: 'passwordless' as const,
    localPassword: '',
    ...extras,
  });

  afterEach(() => {
    clearWindowProfilePickerAPI();
  });

  it('detects that an existing storage space is encrypted', async () => {
    setWindowProfilePickerAPI({
      selectStoragePath: jest.fn(),
      checkExistingSd: jest.fn().mockResolvedValue(true),
      inspectPath: jest
        .fn()
        .mockResolvedValue({ isSd: true, encrypted: true, sdId: 'x', keysPresent: true }),
    });
    const onStateChange = jest.fn();
    render(<StepStorageConfig {...props(state({ existingSdPath: null }), onStateChange)} />);
    await waitFor(() => {
      expect(onStateChange).toHaveBeenCalledWith({
        existingSdPath: '/some/enc',
      });
      expect(onStateChange).toHaveBeenCalledWith({ existingSdEncrypted: { keysPresent: true } });
    });
  });

  it('asks for the passphrase instead of offering to encrypt, and gates Next on it', () => {
    const s = state({ existingSdEncrypted: { keysPresent: true }, attach: attach() });
    const { rerender } = render(<StepStorageConfig {...props(s)} />);
    expect(screen.queryByLabelText(/encrypt my notes/i)).toBeNull();
    expect(screen.getByLabelText('Passphrase')).toBeInTheDocument();
    expect(screen.getByText('Next')).toBeDisabled();

    rerender(
      <StepStorageConfig
        {...props(
          state({
            existingSdEncrypted: { keysPresent: true },
            attach: attach({ secret: 'correct horse' }),
          })
        )}
      />
    );
    expect(screen.getByText('Next')).not.toBeDisabled();
  });

  it('writes the typed passphrase into wizard state', () => {
    const onStateChange = jest.fn();
    render(
      <StepStorageConfig
        {...props(
          state({ existingSdEncrypted: { keysPresent: true }, attach: attach() }),
          onStateChange
        )}
      />
    );
    fireEvent.change(screen.getByLabelText('Passphrase'), { target: { value: 'correct horse' } });
    expect(onStateChange).toHaveBeenCalledWith({
      attach: expect.objectContaining({ secret: 'correct horse' }),
    });
  });

  it('switches to the recovery key', () => {
    const onStateChange = jest.fn();
    render(
      <StepStorageConfig
        {...props(
          state({ existingSdEncrypted: { keysPresent: true }, attach: attach() }),
          onStateChange
        )}
      />
    );
    fireEvent.click(screen.getByText('Use the recovery key instead'));
    expect(onStateChange).toHaveBeenCalledWith({
      attach: expect.objectContaining({ useRecoveryKey: true, secret: '' }),
    });
  });

  it('blocks Next while the keys are still syncing', () => {
    render(
      <StepStorageConfig
        {...props(
          state({ existingSdEncrypted: { keysPresent: false }, attach: attach({ secret: 'x' }) })
        )}
      />
    );
    expect(screen.getByText(/still syncing/i)).toBeInTheDocument();
    expect(screen.getByText('Next')).toBeDisabled();
  });
});

describe('StepStorageConfig encrypted detection races', () => {
  afterEach(() => {
    clearWindowProfilePickerAPI();
  });

  it('ignores a slow answer for a path the user has since left', async () => {
    const resolvers: ((v: unknown) => void)[] = [];
    setWindowProfilePickerAPI({
      selectStoragePath: jest.fn(),
      checkExistingSd: jest.fn().mockResolvedValue(true),
      inspectPath: jest.fn(
        () =>
          new Promise((resolve) => {
            resolvers.push(resolve);
          })
      ),
    });
    const onStateChange = jest.fn();
    const base: StepProps['state'] = {
      profileName: 'P',
      mode: 'custom',
      storagePath: '/enc',
      cloudProvider: null,
      username: '',
      handle: '',
      availableCloudProviders: [],
      defaultStoragePath: '/d',
      customSdName: '',
      profilesBasePath: '/p',
      existingSdPath: '/enc',
      encryption: {
        enabled: false,
        passphrase: '',
        confirm: '',
        mode: 'passwordless',
        localPassword: '',
        betaAcknowledged: false,
      },
    };
    const mk = (state: StepProps['state']): StepProps => ({
      state,
      onStateChange,
      onNext: jest.fn(),
      onBack: jest.fn(),
      onCancel: jest.fn(),
    });
    const { rerender } = render(<StepStorageConfig {...mk(base)} />);
    await waitFor(() => {
      expect(resolvers).toHaveLength(1);
    });
    rerender(<StepStorageConfig {...mk({ ...base, storagePath: '/plain' })} />);
    await waitFor(() => {
      expect(resolvers).toHaveLength(2);
    });

    // The newer lookup (plain folder) answers first, then the stale one (encrypted)
    resolvers[1]?.({ isSd: true, encrypted: false, sdId: 'b', keysPresent: false });
    await waitFor(() => {
      expect(onStateChange).toHaveBeenCalledWith({ existingSdEncrypted: null });
    });
    resolvers[0]?.({ isSd: true, encrypted: true, sdId: 'a', keysPresent: true });
    await new Promise((r) => setTimeout(r, 20));

    const detections = onStateChange.mock.calls
      .map(([arg]) => arg as Record<string, unknown>)
      .filter((arg) => 'existingSdEncrypted' in arg);
    expect(detections[detections.length - 1]).toEqual({ existingSdEncrypted: null });
  });
});

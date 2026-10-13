/**
 * Keyboard and semantics tests for the profile wizard's selectable cards (WCAG 2.1.1, 4.1.2).
 *
 * The mode cards and cloud provider options used to be click-only divs.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { StepModeSelection } from '../StepModeSelection';
import { StepStorageConfig } from '../StepStorageConfig';
import { emptyWizardEncryption, type StepProps } from '../types';
import { expectNoA11yViolations } from '../../../src/__tests__/a11y-test-utils';
import {
  setWindowProfilePickerAPI,
  clearWindowProfilePickerAPI,
} from '../../../src/__tests__/test-utils';

const baseState: StepProps['state'] = {
  profileName: 'Test Profile',
  mode: null,
  storagePath: null,
  cloudProvider: null,
  username: '',
  handle: '',
  availableCloudProviders: [
    { name: 'iCloudDrive', path: '/Users/test/Library/Mobile Documents' },
    { name: 'Dropbox', path: '/Users/test/Dropbox' },
  ],
  defaultStoragePath: '/Users/test/Documents/NoteCove',
  customSdName: '',
  profilesBasePath: '/Users/test/profiles',
  existingSdPath: null,
  encryption: emptyWizardEncryption(),
};

const props = (state: Partial<StepProps['state']> = {}): StepProps => ({
  state: { ...baseState, ...state },
  onStateChange: jest.fn(),
  onNext: jest.fn(),
  onBack: jest.fn(),
  onCancel: jest.fn(),
});

describe('StepModeSelection keyboard accessibility', () => {
  it('exposes the modes as a radio group with the selected mode checked', () => {
    render(<StepModeSelection {...props({ mode: 'local' })} />);
    expect(screen.getByRole('radiogroup')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Local/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: /^Cloud/ })).toHaveAttribute('aria-checked', 'false');
  });

  it.each(['Enter', ' '])('selects a mode with the %j key', (key) => {
    const p = props();
    render(<StepModeSelection {...p} />);
    const local = screen.getByRole('radio', { name: /^Local/ });
    expect(local).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(local, { key });
    expect(p.onStateChange).toHaveBeenCalledWith(expect.objectContaining({ mode: 'local' }));
  });

  it('marks an unavailable mode as disabled and ignores the keyboard', () => {
    const p = props({ availableCloudProviders: [] });
    render(<StepModeSelection {...p} />);
    const cloud = screen.getByRole('radio', { name: /^Cloud/ });
    expect(cloud).toHaveAttribute('aria-disabled', 'true');
    fireEvent.keyDown(cloud, { key: 'Enter' });
    expect(p.onStateChange).not.toHaveBeenCalled();
  });

  it('has no axe violations', async () => {
    const { container } = render(<StepModeSelection {...props({ mode: 'local' })} />);
    await expectNoA11yViolations(container);
  });
});

describe('StepStorageConfig keyboard accessibility', () => {
  beforeEach(() => {
    setWindowProfilePickerAPI({
      selectStoragePath: jest.fn(),
      checkExistingSd: jest.fn().mockResolvedValue(false),
    });
  });
  afterEach(() => {
    clearWindowProfilePickerAPI();
  });

  it('exposes cloud providers as a labelled radio group and selects with the keyboard', () => {
    const p = props({ mode: 'cloud', cloudProvider: 'Dropbox' });
    render(<StepStorageConfig {...p} />);
    expect(screen.getByRole('radiogroup', { name: /Cloud Storage Provider/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Dropbox/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(screen.getByRole('radio', { name: /iCloudDrive/ }), { key: 'Enter' });
    expect(p.onStateChange).toHaveBeenCalledWith({
      cloudProvider: 'iCloudDrive',
      storagePath: '/Users/test/Library/Mobile Documents',
    });
  });

  it('labels the custom folder name input', () => {
    render(<StepStorageConfig {...props({ mode: 'custom' })} />);
    expect(screen.getByLabelText('Folder Name')).toBeInTheDocument();
  });

  it.each(['local', 'cloud', 'custom'] as const)(
    'has no axe violations in %s mode',
    async (mode) => {
      const { container } = render(<StepStorageConfig {...props({ mode })} />);
      await expectNoA11yViolations(container);
    }
  );
});

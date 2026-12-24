/**
 * ProfilePicker keyboard accessibility (WCAG 2.1.1, 4.1.2): profiles were selectable by mouse only.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ProfilePicker } from '../ProfilePicker';
import { expectNoA11yViolations } from '../../src/__tests__/a11y-test-utils';
import {
  setWindowProfilePickerAPI,
  clearWindowProfilePickerAPI,
} from '../../src/__tests__/test-utils';

const profiles = [
  { id: 'a', name: 'Alpha', isDev: false, created: 1, lastUsed: 100 },
  { id: 'b', name: 'Beta', isDev: false, created: 2, lastUsed: 50 },
];

const setup = (): ReturnType<typeof render> => {
  setWindowProfilePickerAPI({
    getProfiles: jest.fn().mockResolvedValue({
      profiles,
      defaultProfileId: null,
      skipPicker: false,
      isDevBuild: false,
      allowOpenAlongside: true,
      lockedProfileIds: [],
    }),
    selectProfile: jest.fn().mockResolvedValue(undefined),
    cancel: jest.fn(),
    createProfile: jest.fn(),
    deleteProfile: jest.fn(),
    renameProfile: jest.fn(),
    getLockedProfileIds: jest.fn().mockResolvedValue([]),
  });
  return render(<ProfilePicker />);
};

describe('ProfilePicker keyboard accessibility', () => {
  afterEach(() => {
    clearWindowProfilePickerAPI();
  });

  it('exposes profiles as a labelled radio group; the selected one is checked', async () => {
    setup();
    await waitFor(() => {
      expect(screen.getByRole('radiogroup', { name: 'Profiles' })).toBeInTheDocument();
    });
    expect(screen.getByRole('radio', { name: /Alpha/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: /Beta/ })).toHaveAttribute('aria-checked', 'false');
  });

  it('selects a profile when it receives keyboard focus or Space', async () => {
    setup();
    const beta = await screen.findByRole('radio', { name: /Beta/ });
    expect(beta).toHaveAttribute('tabindex', '0');
    fireEvent.focus(beta);
    expect(beta).toHaveAttribute('aria-checked', 'true');
    fireEvent.focus(screen.getByRole('radio', { name: /Alpha/ }));
    fireEvent.keyDown(beta, { key: ' ' });
    expect(beta).toHaveAttribute('aria-checked', 'true');
  });

  it('has no axe violations', async () => {
    const { container } = setup();
    await screen.findByRole('radio', { name: /Beta/ });
    await expectNoA11yViolations(container);
  });
});

/**
 * Accessibility test for SDPickerWindow (axe "list" rule, WCAG 1.3.1): List
 * directly contained a bare ListItemButton (renders as a <div>) instead of
 * only <li> children.
 */

import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SDPickerWindow } from '../SDPickerWindow';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

const mockSdList = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  setWindowElectronAPI({
    sd: {
      list: mockSdList,
    },
  });
  mockSdList.mockResolvedValue([
    { id: 'sd-1', name: 'Personal', path: '/Users/test/Personal' },
    { id: 'sd-2', name: 'Work', path: '/Users/test/Work' },
  ]);
});

describe('SDPickerWindow accessibility', () => {
  it('has no axe violations when the SD list is shown', async () => {
    const { container } = render(<SDPickerWindow />);

    await waitFor(() => {
      expect(screen.getByText('Personal')).toBeInTheDocument();
      expect(screen.getByText('Work')).toBeInTheDocument();
    });

    await expectNoA11yViolations(container);
  });
});

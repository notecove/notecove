/**
 * Accessibility tests for AdvancedSearchDialog (axe "list" rule, WCAG 1.3.1).
 */

import { render, act, waitFor, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { AdvancedSearchDialog } from '../AdvancedSearchDialog';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

const mockQueryDirect = jest.fn();
const mockCountDirect = jest.fn().mockResolvedValue(1);
const mockElectronAPI = {
  smartFolder: {
    queryDirect: mockQueryDirect,
    countDirect: mockCountDirect,
    get: jest.fn().mockResolvedValue(null),
    update: jest.fn().mockResolvedValue(undefined),
    create: jest.fn().mockResolvedValue({ id: 'sf-new' }),
  },
  sd: { list: jest.fn().mockResolvedValue([{ id: 'sd-1', name: 'My SD' }]) },
  folder: { list: jest.fn().mockResolvedValue([]) },
  tag: { getAll: jest.fn().mockResolvedValue([]) },
  project: { list: jest.fn().mockResolvedValue([]) },
};

const defaultProps = {
  open: true,
  onClose: jest.fn(),
  onSelectNote: jest.fn(),
  onSelectTask: jest.fn(),
  activeSdId: 'sd-1',
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockQueryDirect.mockResolvedValue([
    { item_type: 'note', id: 'n1', title: 'Alpha Note', sd_id: 'sd-1' },
    { item_type: 'task', id: 't1', title: 'Beta Task', sd_id: 'sd-1', slug_prefix: 'PROJ' },
  ]);
  setWindowElectronAPI(mockElectronAPI);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('AdvancedSearchDialog accessibility', () => {
  it('has no axe violations when results are shown', async () => {
    // MUI's Dialog renders via a React Portal to document.body, not into RTL's default
    // container, so the scan target must be baseElement to actually see the dialog content.
    const { baseElement } = render(<AdvancedSearchDialog {...defaultProps} />);

    await act(async () => {
      jest.advanceTimersByTime(600);
    });

    await waitFor(() => {
      expect(screen.getByText('Alpha Note')).toBeInTheDocument();
    });

    // axe-core's own internal timers are real, not Jest's fake ones — switch back
    // before scanning or the scan never resolves.
    jest.useRealTimers();
    await expectNoA11yViolations(baseElement);
  });
});

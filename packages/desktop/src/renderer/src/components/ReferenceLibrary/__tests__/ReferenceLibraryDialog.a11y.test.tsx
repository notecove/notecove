/**
 * Accessibility test for ReferenceLibraryDialog's results list (axe "list"
 * rule, WCAG 1.3.1): List directly contained a bare ListItemButton (renders
 * as a <div>) instead of only <li> children.
 */

import { render, waitFor, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ReferenceLibraryDialog } from '../ReferenceLibraryDialog';
import { setWindowElectronAPI } from '../../../__tests__/test-utils';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';
import type { ReferenceCacheData } from '../../../types/electron/reference-types';

const mockListBySD = jest.fn();
const mockDelete = jest.fn();

const mockElectronAPI = {
  reference: {
    listBySD: mockListBySD,
    delete: mockDelete,
  },
  shell: {
    openExternal: jest.fn(),
  },
};

function makeRef(overrides: Partial<ReferenceCacheData>): ReferenceCacheData {
  return {
    id: 'ref-1',
    sdId: 'sd-1',
    citekey: 'smith2020',
    title: 'A Study of Things',
    authorsJson: JSON.stringify(['Smith, J.']),
    year: 2020,
    abstract: '',
    journal: '',
    doi: '',
    url: '',
    type: 'article',
    tagsJson: '[]',
    sourceFile: '',
    created: Date.now(),
    modified: Date.now(),
    deleted: false,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  setWindowElectronAPI(mockElectronAPI);
  mockListBySD.mockResolvedValue([
    makeRef({ id: 'ref-1', citekey: 'smith2020', title: 'A Study of Things' }),
    makeRef({ id: 'ref-2', citekey: 'jones2021', title: 'Another Study' }),
  ]);
});

describe('ReferenceLibraryDialog accessibility', () => {
  it('has no axe violations when the reference list is shown', async () => {
    // MUI's Dialog renders via a React Portal to document.body, not into
    // RTL's default container, so the scan target must be baseElement.
    const { baseElement } = render(<ReferenceLibraryDialog open onClose={jest.fn()} sdId="sd-1" />);

    await waitFor(() => {
      expect(screen.getByText('A Study of Things')).toBeInTheDocument();
      expect(screen.getByText('Another Study')).toBeInTheDocument();
    });

    await expectNoA11yViolations(baseElement);
  });

  it('has no axe violations in the duplicate-confirmation list', async () => {
    mockListBySD.mockResolvedValue([
      makeRef({ id: 'ref-1', citekey: 'dup2020', title: 'First Copy', modified: 100 }),
      makeRef({ id: 'ref-2', citekey: 'dup2020', title: 'Second Copy', modified: 200 }),
      makeRef({ id: 'ref-3', citekey: 'dup2020', title: 'Third Copy', modified: 300 }),
    ]);

    const { baseElement } = render(<ReferenceLibraryDialog open onClose={jest.fn()} sdId="sd-1" />);

    const dedupeButton = await screen.findByRole('button', { name: /duplicate/i });
    fireEvent.click(dedupeButton);

    await waitFor(() => {
      expect(screen.getByText('Remove Duplicate References')).toBeInTheDocument();
    });

    await expectNoA11yViolations(baseElement);
  });
});

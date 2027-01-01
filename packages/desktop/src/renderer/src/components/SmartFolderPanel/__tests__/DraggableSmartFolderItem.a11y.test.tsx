/**
 * Accessibility tests for DraggableSmartFolderItem:
 * - axe "list" rule (WCAG 1.3.1): ListItemButton rendered with no <li> wrapper
 * - nested interactive controls (WCAG 4.1.2): options IconButton was nested
 *   inside the row ListItemButton
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { FilterAlt as FilterAltIcon } from '@mui/icons-material';
import { DraggableSmartFolderItem } from '../DraggableSmartFolderItem';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

const folder = { id: 'sf-1', name: 'My Smart Folder', icon: 'filter' };

const defaultProps = {
  folder,
  index: 0,
  isSelected: false,
  iconComponent: FilterAltIcon,
  onClick: jest.fn(),
  onMenuOpen: jest.fn(),
  onReorder: jest.fn(),
  onReorderEnd: jest.fn(),
};

describe('DraggableSmartFolderItem accessibility', () => {
  it('has no axe violations (wrapped in <li>, no nested interactive controls)', async () => {
    const { container } = render(
      <ul>
        <DraggableSmartFolderItem {...defaultProps} />
      </ul>
    );
    await screen.findByText('My Smart Folder');
    await expectNoA11yViolations(container);
  });

  it('names the options icon button', async () => {
    render(
      <ul>
        <DraggableSmartFolderItem {...defaultProps} />
      </ul>
    );
    await screen.findByText('My Smart Folder');
    expect(screen.getByRole('button', { name: 'Options for My Smart Folder' })).toBeInTheDocument();
  });
});

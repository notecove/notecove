/**
 * Accessibility tests for the custom column list in board settings (WCAG 1.3.1, 4.1.2).
 *
 * The move/delete icon buttons and the column name inputs used to have no accessible name,
 * and the list contained non-<li> children.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CustomColumnConfig } from '../CustomColumnConfig';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

const columns = [
  { id: 'c1', name: 'First', color: '#f00', order: 0 },
  { id: 'c2', name: 'Second', color: '#0f0', order: 1, filter: '{"tagIds":["urgent"]}' },
] as never;

const renderConfig = () =>
  render(
    <CustomColumnConfig
      columns={columns}
      onChange={jest.fn()}
      states={[]}
      types={[]}
      tags={['urgent']}
    />
  );

describe('CustomColumnConfig accessibility', () => {
  it('names every icon button after its column', () => {
    renderConfig();
    expect(screen.getByRole('button', { name: 'Move First up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move First down' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Move Second up' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Move Second down' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete column First' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete column Second' })).toBeInTheDocument();
  });

  it('labels each column name input', () => {
    renderConfig();
    expect(screen.getByRole('textbox', { name: 'Name of column 1' })).toHaveValue('First');
    expect(screen.getByRole('textbox', { name: 'Name of column 2' })).toHaveValue('Second');
  });

  it('has no axe violations', async () => {
    const { container } = renderConfig();
    await expectNoA11yViolations(container);
  });

  it('has no axe violations with the tag picker open', async () => {
    const { container } = renderConfig();
    fireEvent.click(screen.getByRole('button', { name: 'Edit filter for Second' }));
    expect(screen.getByRole('button', { name: '#urgent, included' })).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});

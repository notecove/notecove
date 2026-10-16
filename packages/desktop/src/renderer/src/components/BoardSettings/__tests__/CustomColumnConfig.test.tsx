import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CustomColumnConfig } from '../CustomColumnConfig';

const columns = [
  { id: 'c1', name: 'Urgent', color: '#f00', order: 0, filter: '{"subtreeTaskId":"t1"}' },
] as never;

describe('CustomColumnConfig subtree picker', () => {
  it('offers a task picker for the subtree criterion when tasks are provided', () => {
    render(
      <CustomColumnConfig
        columns={columns}
        onChange={jest.fn()}
        states={[]}
        types={[]}
        tasks={[{ id: 't1', slug: 'PRJ-1', title: 'Epic' }]}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Edit filter for Urgent' }));
    expect(screen.getByRole('combobox', { name: /subtree of/i })).toBeInTheDocument();
  });

  it('falls back to a removable chip without tasks', () => {
    render(<CustomColumnConfig columns={columns} onChange={jest.fn()} states={[]} types={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit filter for Urgent' }));
    expect(screen.getByLabelText('Remove subtree filter')).toBeInTheDocument();
  });
});

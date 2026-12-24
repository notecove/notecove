import type React from 'react';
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

describe('CustomColumnConfig tags', () => {
  const urgent = [{ id: 'c1', name: 'Urgent', color: '#f00', order: 0 }] as never;

  const open = (ui: React.ReactElement) => {
    render(ui);
    fireEvent.click(screen.getByRole('button', { name: 'Edit filter for Urgent' }));
  };

  it('offers the available tags as filter chips', () => {
    open(
      <CustomColumnConfig
        columns={urgent}
        onChange={jest.fn()}
        states={[]}
        types={[]}
        tags={['urgent', 'review']}
      />
    );
    expect(screen.getByRole('button', { name: '#urgent, not selected' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '#review, not selected' })).toBeInTheDocument();
  });

  it('writes the chosen tag into the column filter', () => {
    const onChange = jest.fn();
    open(
      <CustomColumnConfig
        columns={urgent}
        onChange={onChange}
        states={[]}
        types={[]}
        tags={['urgent', 'review']}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: '#review, not selected' }));
    const updated = (onChange.mock.calls[0][0] as { filter?: string }[])[0];
    expect(JSON.parse(updated?.filter ?? '{}')).toEqual({ tagIds: ['review'] });
  });

  it('lists a tag already in the filter even when it is not in the available tags', () => {
    open(
      <CustomColumnConfig
        columns={
          [
            { id: 'c1', name: 'Urgent', color: '#f00', order: 0, filter: '{"tagIds":["gone"]}' },
          ] as never
        }
        onChange={jest.fn()}
        states={[]}
        types={[]}
        tags={[]}
      />
    );
    expect(screen.getByRole('button', { name: '#gone, included' })).toBeInTheDocument();
  });

  it('lists an excluded tag that is not in the available tags, and keeps it when adding one', () => {
    const onChange = jest.fn();
    open(
      <CustomColumnConfig
        columns={
          [
            {
              id: 'c1',
              name: 'Urgent',
              color: '#f00',
              order: 0,
              filter: '{"excludeTagIds":["gone"]}',
            },
          ] as never
        }
        onChange={onChange}
        states={[]}
        types={[]}
        tags={['review']}
      />
    );
    expect(screen.getByRole('button', { name: '#gone, excluded' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '#review, not selected' }));
    const updated = (onChange.mock.calls[0][0] as { filter?: string }[])[0];
    expect(JSON.parse(updated?.filter ?? '{}')).toEqual({
      tagIds: ['review'],
      excludeTagIds: ['gone'],
    });
  });

  it('shows no Tags section when there are no tags at all', () => {
    open(<CustomColumnConfig columns={urgent} onChange={jest.fn()} states={[]} types={[]} />);
    expect(screen.queryByText('Tags')).not.toBeInTheDocument();
  });
});

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { AdhocFilterPopover } from '../AdhocFilterPopover';

const states = [
  { id: 's1', name: 'Todo', color: '#000', order: 0, isTerminal: false },
  { id: 's2', name: 'Done', color: '#0f0', order: 1, isTerminal: true },
] as never;
const tasks = [{ id: 't1', slug: 'PRJ-1', title: 'Epic' }];

beforeAll(() => {
  Object.defineProperty(window, 'electronAPI', {
    writable: true,
    value: { tag: { getAll: jest.fn().mockResolvedValue([{ id: 'x', name: 'urgent' }]) } },
  });
});

function renderPopover(over: Partial<React.ComponentProps<typeof AdhocFilterPopover>> = {}) {
  const anchor = document.createElement('button');
  document.body.appendChild(anchor);
  const props = {
    anchorEl: anchor,
    open: true,
    onClose: jest.fn(),
    filter: {},
    onChange: jest.fn(),
    states,
    types: [],
    tasks,
    ...over,
  };
  render(<AdhocFilterPopover {...props} />);
  return props;
}

describe('AdhocFilterPopover', () => {
  it('is a named dialog containing the filter controls', () => {
    renderPopover();
    expect(screen.getByRole('dialog', { name: /task filters/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Todo')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /subtree/i })).toBeInTheDocument();
  });

  it('renders nothing when closed', () => {
    renderPopover({ open: false });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('reports changes as a filter object', () => {
    const { onChange } = renderPopover();
    fireEvent.click(screen.getByLabelText('Todo'));
    expect(onChange).toHaveBeenCalledWith({ stateIds: ['s1'] });
  });

  it('reports an empty filter object when the last criterion is removed', () => {
    const { onChange } = renderPopover({ filter: { stateIds: ['s1'] } });
    fireEvent.click(screen.getByLabelText('Todo'));
    expect(onChange).toHaveBeenCalledWith({});
  });

  it('offers known tags', async () => {
    renderPopover();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '#urgent, not selected' })).toBeInTheDocument();
    });
  });

  it('keeps selected tags visible even when they are no longer known tags', async () => {
    renderPopover({ filter: { tagIds: ['gone'], excludeTagIds: ['old'] } });
    expect(screen.getByRole('button', { name: '#gone, included' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '#old, excluded' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '#urgent, not selected' })).toBeInTheDocument();
    });
  });

  it('closes on Escape', () => {
    const { onClose } = renderPopover();
    fireEvent.keyDown(screen.getByRole('dialog', { name: /task filters/i }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

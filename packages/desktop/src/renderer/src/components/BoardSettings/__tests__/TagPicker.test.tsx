/**
 * TagPicker tests: searchable, tri-state (include / exclude / neutral) tag chips for board filters.
 */

import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { TagPicker } from '../TagPicker';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

const tags = ['urgent', 'review', 'ios', 'Backlog'];

const setup = (included: string[] = [], excluded: string[] = []) => {
  const onChange = jest.fn();
  const utils = render(
    <TagPicker tags={tags} included={included} excluded={excluded} onChange={onChange} />
  );
  return { onChange, ...utils };
};

describe('TagPicker', () => {
  it('renders a chip for every tag', () => {
    setup();
    for (const tag of tags) {
      expect(screen.getByRole('button', { name: `#${tag}, not selected` })).toBeInTheDocument();
    }
  });

  it('cycles neutral → include on click', () => {
    const { onChange } = setup();
    fireEvent.click(screen.getByRole('button', { name: '#urgent, not selected' }));
    expect(onChange).toHaveBeenCalledWith(['urgent'], []);
  });

  it('cycles include → exclude on click', () => {
    const { onChange } = setup(['urgent', 'ios']);
    fireEvent.click(screen.getByRole('button', { name: '#urgent, included' }));
    expect(onChange).toHaveBeenCalledWith(['ios'], ['urgent']);
  });

  it('cycles exclude → neutral on click', () => {
    const { onChange } = setup([], ['urgent', 'ios']);
    fireEvent.click(screen.getByRole('button', { name: '#urgent, excluded' }));
    expect(onChange).toHaveBeenCalledWith([], ['ios']);
  });

  it('is operable with the keyboard', () => {
    const { onChange } = setup();
    fireEvent.keyDown(screen.getByRole('button', { name: '#review, not selected' }), {
      key: 'Enter',
    });
    expect(onChange).toHaveBeenCalledWith(['review'], []);
  });

  it('filters chips with the search box, case-insensitively', () => {
    setup();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search tags' }), {
      target: { value: 'BACK' },
    });
    expect(screen.getByRole('button', { name: '#Backlog, not selected' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '#urgent, not selected' })).not.toBeInTheDocument();
  });

  it('shows a message and announces when nothing matches', () => {
    setup();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search tags' }), {
      target: { value: 'zzz' },
    });
    expect(screen.getAllByText('No tags match your search')).toHaveLength(2); // visible + live region
    expect(screen.getByRole('status')).toHaveTextContent('No tags match');
  });

  it('announces the match count while searching', () => {
    setup();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search tags' }), {
      target: { value: 're' },
    });
    expect(screen.getByRole('status')).toHaveTextContent('1 tag matches');
  });

  it('lists selected tags in a separate Selected group, ahead of the rest', () => {
    setup(['ios'], ['review']);
    const selected = screen.getByRole('group', { name: 'Selected tags' });
    expect(within(selected).getByRole('button', { name: '#ios, included' })).toBeInTheDocument();
    expect(within(selected).getByRole('button', { name: '#review, excluded' })).toBeInTheDocument();
    expect(within(selected).queryByRole('button', { name: /urgent/ })).not.toBeInTheDocument();
    // not duplicated in the main list
    expect(screen.getAllByRole('button', { name: /#ios/ })).toHaveLength(1);
  });

  it('shows a tag listed as both included and excluded once, as included', () => {
    setup(['ios'], ['ios']);
    expect(screen.getAllByRole('button', { name: /#ios/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: '#ios, included' })).toBeInTheDocument();
  });

  it('keeps selected tags visible when the search does not match them', () => {
    setup(['ios']);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search tags' }), {
      target: { value: 'urg' },
    });
    expect(screen.getByRole('button', { name: '#ios, included' })).toBeInTheDocument();
  });

  it('shows selected tags that are not in the available list', () => {
    setup(['gone']);
    expect(screen.getByRole('button', { name: '#gone, included' })).toBeInTheDocument();
  });

  it('renders no Selected group when nothing is selected', () => {
    setup();
    expect(screen.queryByRole('group', { name: 'Selected tags' })).not.toBeInTheDocument();
  });

  it('does not show note counts', () => {
    setup();
    expect(screen.queryByText(/^\d+$/)).not.toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = setup(['ios'], ['review']);
    await expectNoA11yViolations(container);
  });
});

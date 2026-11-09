import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ColumnSortEditor } from '../ColumnSortEditor';

const sortJson = (criteria: unknown[]) => JSON.stringify({ criteria });

/** Open an MUI select by its label and pick an option */
function choose(label: string, option: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
}

describe('ColumnSortEditor', () => {
  it('shows "No sort" and no second row when unsorted', () => {
    render(<ColumnSortEditor sort={undefined} onChange={jest.fn()} />);
    expect(screen.getByRole('combobox', { name: 'Sort by' })).toHaveTextContent('No sort');
    expect(screen.queryByRole('combobox', { name: 'Then by' })).not.toBeInTheDocument();
  });

  // GH #61: "No sort" / "None" show while the value is empty; an unshrunk label would draw over them
  it('keeps the label shrunk while an empty select shows its "No sort" / "None" text', () => {
    const { rerender } = render(<ColumnSortEditor sort={undefined} onChange={jest.fn()} />);
    expect(screen.getByText('Sort by', { selector: '[data-shrink]' })).toHaveAttribute(
      'data-shrink',
      'true'
    );

    rerender(
      <ColumnSortEditor
        sort={sortJson([{ key: 'priority', direction: 'asc' }])}
        onChange={jest.fn()}
      />
    );
    expect(screen.getByText('Then by', { selector: '[data-shrink]' })).toHaveAttribute(
      'data-shrink',
      'true'
    );
  });

  it('emits a sort when a key is chosen (ascending by default)', () => {
    const onChange = jest.fn();
    render(<ColumnSortEditor sort={undefined} onChange={onChange} />);
    choose('Sort by', 'Priority');
    expect(onChange).toHaveBeenCalledWith(sortJson([{ key: 'priority', direction: 'asc' }]));
  });

  it('labels the direction in words for the chosen key', () => {
    render(
      <ColumnSortEditor
        sort={sortJson([{ key: 'priority', direction: 'asc' }])}
        onChange={jest.fn()}
      />
    );
    expect(screen.getByRole('combobox', { name: 'Sort by direction' })).toHaveTextContent(
      'Highest first'
    );
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Sort by direction' }));
    expect(screen.getByRole('option', { name: 'Lowest first' })).toBeInTheDocument();
  });

  it('uses date wording for created and last modified', () => {
    render(
      <ColumnSortEditor
        sort={sortJson([{ key: 'modified', direction: 'desc' }])}
        onChange={jest.fn()}
      />
    );
    expect(screen.getByRole('combobox', { name: 'Sort by direction' })).toHaveTextContent(
      'Newest first'
    );
  });

  it('changes the direction', () => {
    const onChange = jest.fn();
    render(
      <ColumnSortEditor
        sort={sortJson([{ key: 'priority', direction: 'asc' }])}
        onChange={onChange}
      />
    );
    choose('Sort by direction', 'Lowest first');
    expect(onChange).toHaveBeenCalledWith(sortJson([{ key: 'priority', direction: 'desc' }]));
  });

  it('offers a second key that excludes the first, and keeps both', () => {
    const onChange = jest.fn();
    render(
      <ColumnSortEditor
        sort={sortJson([{ key: 'priority', direction: 'asc' }])}
        onChange={onChange}
      />
    );
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Then by' }));
    expect(screen.queryByRole('option', { name: 'Priority' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Last modified' }));
    expect(onChange).toHaveBeenCalledWith(
      sortJson([
        { key: 'priority', direction: 'asc' },
        { key: 'modified', direction: 'asc' },
      ])
    );
  });

  it('choosing "No sort" for the first key clears everything', () => {
    const onChange = jest.fn();
    render(
      <ColumnSortEditor
        sort={sortJson([
          { key: 'priority', direction: 'asc' },
          { key: 'created', direction: 'desc' },
        ])}
        onChange={onChange}
      />
    );
    choose('Sort by', 'No sort');
    expect(onChange).toHaveBeenCalledWith(undefined);
  });

  it('choosing "No second sort" drops only the second key', () => {
    const onChange = jest.fn();
    render(
      <ColumnSortEditor
        sort={sortJson([
          { key: 'priority', direction: 'asc' },
          { key: 'created', direction: 'desc' },
        ])}
        onChange={onChange}
      />
    );
    choose('Then by', 'None');
    expect(onChange).toHaveBeenCalledWith(sortJson([{ key: 'priority', direction: 'asc' }]));
  });

  describe('tag key', () => {
    it('shows prefix and mode, defaulting to numeric, and emits them', () => {
      const onChange = jest.fn();
      render(<ColumnSortEditor sort={undefined} onChange={onChange} />);
      choose('Sort by', 'Tag');
      expect(onChange).toHaveBeenLastCalledWith(
        sortJson([{ key: 'tag', direction: 'asc', tagPrefix: '', tagMode: 'numeric' }])
      );
    });

    it('edits the prefix and the mode', () => {
      const onChange = jest.fn();
      render(
        <ColumnSortEditor
          sort={sortJson([{ key: 'tag', direction: 'asc', tagPrefix: '', tagMode: 'numeric' }])}
          onChange={onChange}
        />
      );
      fireEvent.change(screen.getByRole('textbox', { name: 'Sort by tag prefix' }), {
        target: { value: '#pr-' },
      });
      expect(onChange).toHaveBeenLastCalledWith(
        sortJson([{ key: 'tag', direction: 'asc', tagPrefix: '#pr-', tagMode: 'numeric' }])
      );
      choose('Sort by tag mode', 'Natural');
      expect(onChange).toHaveBeenLastCalledWith(
        sortJson([{ key: 'tag', direction: 'asc', tagPrefix: '', tagMode: 'natural' }])
      );
    });

    it('words tag directions as smallest/largest first', () => {
      render(
        <ColumnSortEditor
          sort={sortJson([{ key: 'tag', direction: 'desc', tagPrefix: 'pr-', tagMode: 'lexical' }])}
          onChange={jest.fn()}
        />
      );
      expect(screen.getByRole('combobox', { name: 'Sort by direction' })).toHaveTextContent(
        'Largest first'
      );
    });
  });

  it('offers state as a sort key and words its direction as list order', () => {
    const onChange = jest.fn();
    render(<ColumnSortEditor sort={undefined} onChange={onChange} />);
    choose('Sort by', 'State');
    expect(onChange).toHaveBeenCalledWith(sortJson([{ key: 'state', direction: 'asc' }]));

    render(
      <ColumnSortEditor
        sort={sortJson([{ key: 'state', direction: 'asc' }])}
        onChange={jest.fn()}
      />
    );
    expect(screen.getAllByRole('combobox', { name: 'Sort by direction' })[0]).toHaveTextContent(
      'State list order'
    );
  });

  it('explains that sorted columns have no manual ordering', () => {
    render(
      <ColumnSortEditor
        sort={sortJson([{ key: 'priority', direction: 'asc' }])}
        onChange={jest.fn()}
      />
    );
    expect(screen.getByText(/manual ordering is off/i)).toBeInTheDocument();
  });

  it('treats an unusable stored sort as no sort', () => {
    render(<ColumnSortEditor sort="garbage" onChange={jest.fn()} />);
    expect(screen.getByRole('combobox', { name: 'Sort by' })).toHaveTextContent('No sort');
  });
});

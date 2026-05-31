/**
 * LinkInputPopover Tests
 */

import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { LinkInputPopover } from '../LinkInputPopover';

describe('LinkInputPopover', () => {
  it('passes https:// URL through unchanged', () => {
    const onSubmit = jest.fn();
    render(<LinkInputPopover onSubmit={onSubmit} onCancel={jest.fn()} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'https://example.com' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith('https://example.com');
  });

  it('prepends https:// to bare domain', () => {
    const onSubmit = jest.fn();
    render(<LinkInputPopover onSubmit={onSubmit} onCancel={jest.fn()} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'example.com' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith('https://example.com');
  });

  it('passes shortcuts:// URL through unchanged without prepending https://', () => {
    const onSubmit = jest.fn();
    render(<LinkInputPopover onSubmit={onSubmit} onCancel={jest.fn()} />);
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'shortcuts://run?name=MyShortcut' },
    });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith('shortcuts://run?name=MyShortcut');
  });

  it('passes shortcuts:// URL with special chars through unchanged', () => {
    const onSubmit = jest.fn();
    render(<LinkInputPopover onSubmit={onSubmit} onCancel={jest.fn()} />);
    const url = 'shortcuts://run-shortcut?name=Find%20Note&input=text&text=Conditions%20%26%20Meds';
    fireEvent.change(screen.getByRole('textbox'), { target: { value: url } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledWith(url);
  });
});

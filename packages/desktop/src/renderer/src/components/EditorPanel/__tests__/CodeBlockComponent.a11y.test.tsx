/**
 * Accessibility tests for the code block language selector (WCAG 4.1.2).
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ThemeProvider, createTheme } from '@mui/material';
import type { NodeViewProps } from '@tiptap/react';
import { CodeBlockComponent } from '../CodeBlockComponent';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

const props = {
  node: {
    attrs: { language: 'javascript' },
    textContent: 'const x = 1;',
    type: { name: 'codeBlock' },
  },
  updateAttributes: jest.fn(),
  editor: {},
  getPos: jest.fn(),
  decorations: [],
  selected: false,
  extension: {},
  deleteNode: jest.fn(),
} as unknown as NodeViewProps;

const renderBlock = () =>
  render(
    <ThemeProvider theme={createTheme({ palette: { mode: 'dark' } })}>
      <CodeBlockComponent {...props} />
    </ThemeProvider>
  );

describe('CodeBlockComponent accessibility', () => {
  it('names the language selector', () => {
    renderBlock();
    expect(screen.getByRole('combobox', { name: 'Code language' })).toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    const { container } = renderBlock();
    await expectNoA11yViolations(container);
  });
});

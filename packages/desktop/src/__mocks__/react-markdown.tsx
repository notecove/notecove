/**
 * Mock for react-markdown (ESM package — not compatible with Jest CJS transform)
 *
 * Renders children as a simple div with the markdown string as text content.
 * This is sufficient for unit tests that verify content is passed and rendered.
 */

import React from 'react';

interface ReactMarkdownProps {
  children: string;
  [key: string]: unknown;
}

const ReactMarkdown = ({ children }: ReactMarkdownProps): React.ReactElement => (
  <div data-testid="markdown-content">{children}</div>
);

export default ReactMarkdown;

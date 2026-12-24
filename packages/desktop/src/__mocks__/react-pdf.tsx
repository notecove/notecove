/**
 * Mock for react-pdf library
 *
 * Used in Jest tests to avoid ES module import issues with react-pdf.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-call */

import React from 'react';

// Mock pdfjs object
export const pdfjs = {
  version: '3.11.174',
  GlobalWorkerOptions: {
    workerSrc: '',
  },
};

// Mock Document component
export const Document: React.FC<any> = ({ children, onLoadSuccess, loading }) => {
  // Simulate successful load
  React.useEffect(() => {
    if (onLoadSuccess) {
      onLoadSuccess({ numPages: 1 });
    }
  }, [onLoadSuccess]);

  return <div data-testid="pdf-document">{loading || children}</div>;
};

// Mock Page component
export const Page: React.FC<any> = () => {
  return <div data-testid="pdf-page">Page content</div>;
};

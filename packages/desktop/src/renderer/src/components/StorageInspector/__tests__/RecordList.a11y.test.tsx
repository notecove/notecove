/**
 * Accessibility test for RecordList (axe "list" rule, WCAG 1.3.1): List
 * directly contained a bare ListItemButton (renders as a <div>) instead of
 * only <li> children.
 */

import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { RecordList, type RecordInfo } from '../RecordList';
import { expectNoA11yViolations } from '../../../__tests__/a11y-test-utils';

const records: RecordInfo[] = [
  {
    index: 0,
    timestamp: Date.now(),
    sequence: 1,
    dataSize: 128,
    startOffset: 0,
    endOffset: 128,
    dataStartOffset: 16,
  },
  {
    index: 1,
    timestamp: Date.now(),
    sequence: 2,
    dataSize: 256,
    startOffset: 128,
    endOffset: 384,
    dataStartOffset: 144,
  },
];

describe('RecordList accessibility', () => {
  it('has no axe violations when records are shown', async () => {
    const { container } = render(<RecordList records={records} />);
    await expectNoA11yViolations(container);
  });
});

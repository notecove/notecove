/**
 * Smoke tests for the shared jest-axe helper: it must pass accessible markup and must
 * report a known violation (otherwise every `*.a11y.test.tsx` built on it proves nothing).
 */

/* eslint-disable jsx-a11y/control-has-associated-label -- the unnamed buttons are the deliberate violations under test */
import { render } from '@testing-library/react';
import { getA11yViolations, expectNoA11yViolations, formatA11yViolations } from './a11y-test-utils';

describe('a11y-test-utils', () => {
  it('reports no violations for an accessible button', async () => {
    const { container } = render(<button>Save</button>);
    expect(await getA11yViolations(container)).toEqual([]);
    await expectNoA11yViolations(container);
  });

  it('reports a button without an accessible name', async () => {
    const { container } = render(<button />);
    const violations = await getA11yViolations(container);
    expect(violations.map((v) => v.id)).toContain('button-name');
  });

  it('expectNoA11yViolations throws a readable message for a violation', async () => {
    const { container } = render(<button />);
    await expect(expectNoA11yViolations(container)).rejects.toThrow(/button-name/);
  });

  it('formats violations with rule id, help, WCAG tags and the failing selector', async () => {
    const { container } = render(<button id="unnamed" />);
    const text = formatA11yViolations(await getA11yViolations(container));
    expect(text).toContain('button-name');
    expect(text).toContain('#unnamed');
    expect(text).toMatch(/wcag/i);
  });
});

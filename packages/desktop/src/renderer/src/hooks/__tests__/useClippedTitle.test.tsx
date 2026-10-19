import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { useClippedTitle } from '../useClippedTitle';

function Probe({ text, scrollWidth }: { text: string; scrollWidth: number }) {
  const props = useClippedTitle<HTMLSpanElement>(text);
  return (
    <span
      data-testid="probe"
      {...props}
      ref={(node) => {
        if (node) {
          Object.defineProperty(node, 'scrollWidth', { value: scrollWidth, configurable: true });
          Object.defineProperty(node, 'clientWidth', { value: 100, configurable: true });
        }
        props.ref.current = node;
      }}
    >
      {text}
    </span>
  );
}

describe('useClippedTitle', () => {
  it('has no title before hover', () => {
    render(<Probe text="Long title" scrollWidth={300} />);
    expect(screen.getByTestId('probe')).not.toHaveAttribute('title');
  });

  it('adds the title on hover when clipped', () => {
    render(<Probe text="Long title" scrollWidth={300} />);
    fireEvent.mouseEnter(screen.getByTestId('probe'));
    expect(screen.getByTestId('probe')).toHaveAttribute('title', 'Long title');
  });

  it('adds no title on hover when text fits', () => {
    render(<Probe text="Short" scrollWidth={100} />);
    fireEvent.mouseEnter(screen.getByTestId('probe'));
    expect(screen.getByTestId('probe')).not.toHaveAttribute('title');
  });
});

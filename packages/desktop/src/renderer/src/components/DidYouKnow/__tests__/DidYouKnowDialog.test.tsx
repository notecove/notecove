import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { DidYouKnowDialog } from '../DidYouKnowDialog';
import type { Tip } from '../tips';

const SAMPLE_TIP: Tip = {
  id: 'test-tip',
  title: 'Test tip title',
  content: 'This is **bold** tip content.',
};

const TIP_WITH_IMAGE: Tip = {
  id: 'tip-with-image',
  title: 'Tip with image',
  content: 'Content with a screenshot.',
  imageSrc: '/fake/path/screenshot.png',
};

describe('DidYouKnowDialog', () => {
  it('renders the dialog when open=true', () => {
    render(
      <DidYouKnowDialog open={true} tip={SAMPLE_TIP} onClose={jest.fn()} onDisable={jest.fn()} />
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('does not render dialog content when open=false', () => {
    render(
      <DidYouKnowDialog open={false} tip={SAMPLE_TIP} onClose={jest.fn()} onDisable={jest.fn()} />
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('displays the tip title', () => {
    render(
      <DidYouKnowDialog open={true} tip={SAMPLE_TIP} onClose={jest.fn()} onDisable={jest.fn()} />
    );
    expect(screen.getByText('Test tip title')).toBeInTheDocument();
  });

  it('passes tip content to markdown renderer', () => {
    render(
      <DidYouKnowDialog open={true} tip={SAMPLE_TIP} onClose={jest.fn()} onDisable={jest.fn()} />
    );
    // The mock renders markdown as plain text inside [data-testid="markdown-content"]
    const markdownEl = screen.getByTestId('markdown-content');
    expect(markdownEl).toHaveTextContent(SAMPLE_TIP.content);
  });

  it('shows a "Did you know?" heading', () => {
    render(
      <DidYouKnowDialog open={true} tip={SAMPLE_TIP} onClose={jest.fn()} onDisable={jest.fn()} />
    );
    expect(screen.getByText(/did you know/i)).toBeInTheDocument();
  });

  it('calls onClose when "Got it" is clicked', () => {
    const onClose = jest.fn();
    render(
      <DidYouKnowDialog open={true} tip={SAMPLE_TIP} onClose={onClose} onDisable={jest.fn()} />
    );
    fireEvent.click(screen.getByRole('button', { name: /got it/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a "Next tip" button when onNext is provided', () => {
    render(
      <DidYouKnowDialog
        open={true}
        tip={SAMPLE_TIP}
        onClose={jest.fn()}
        onDisable={jest.fn()}
        onNext={jest.fn()}
      />
    );
    expect(screen.getByRole('button', { name: /next tip/i })).toBeInTheDocument();
  });

  it('does not show "Next tip" button when onNext is not provided', () => {
    render(
      <DidYouKnowDialog open={true} tip={SAMPLE_TIP} onClose={jest.fn()} onDisable={jest.fn()} />
    );
    expect(screen.queryByRole('button', { name: /next tip/i })).not.toBeInTheDocument();
  });

  it('calls onNext when "Next tip" is clicked', () => {
    const onNext = jest.fn();
    render(
      <DidYouKnowDialog
        open={true}
        tip={SAMPLE_TIP}
        onClose={jest.fn()}
        onDisable={jest.fn()}
        onNext={onNext}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /next tip/i }));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('calls onDisable when "Don\'t show tips" is clicked', () => {
    const onDisable = jest.fn();
    render(
      <DidYouKnowDialog open={true} tip={SAMPLE_TIP} onClose={jest.fn()} onDisable={onDisable} />
    );
    fireEvent.click(screen.getByRole('button', { name: /don't show tips/i }));
    expect(onDisable).toHaveBeenCalledTimes(1);
  });

  it('renders an image when imageSrc is provided', () => {
    render(
      <DidYouKnowDialog
        open={true}
        tip={TIP_WITH_IMAGE}
        onClose={jest.fn()}
        onDisable={jest.fn()}
      />
    );
    const img = screen.getByRole('img');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', '/fake/path/screenshot.png');
  });

  it('does not render an image when imageSrc is absent', () => {
    render(
      <DidYouKnowDialog open={true} tip={SAMPLE_TIP} onClose={jest.fn()} onDisable={jest.fn()} />
    );
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('displays tip alt text on the image using the tip title', () => {
    render(
      <DidYouKnowDialog
        open={true}
        tip={TIP_WITH_IMAGE}
        onClose={jest.fn()}
        onDisable={jest.fn()}
      />
    );
    expect(screen.getByRole('img')).toHaveAttribute('alt', 'Tip with image');
  });
});

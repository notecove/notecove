import type React from 'react';

/** Runs `action` when Enter or Space is pressed, so a clickable non-button behaves like a button. */
export const onActivateKey =
  (action: () => void) =>
  (e: React.KeyboardEvent): void => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      action();
    }
  };

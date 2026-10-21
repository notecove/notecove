/**
 * useLinkOpenMenu
 *
 * Wires a link element to the open menu: right-click, or the ContextMenu key /
 * Shift+F10 when the element is focusable (WCAG 2.1.1).
 */

import React, { useCallback, useState } from 'react';
import { LinkOpenMenu } from './LinkOpenMenu';
import type { LinkTarget } from './linkOpenActions';

interface Options {
  /** Navigate in place; when omitted, "Open" is not offered */
  onOpen?: (target: LinkTarget) => void;
  /**
   * Also open on Enter/Space. For elements whose only action is this menu
   * (role="button" aria-haspopup="menu"), where Enter/Space is the expected key.
   */
  openOnActivate?: boolean;
  /** Per-target override: whether "Open" is offered (default: whenever onOpen is given) */
  canOpen?: (target: LinkTarget) => boolean;
}

interface OpenState {
  target: LinkTarget;
  position: { top: number; left: number };
}

export function useLinkOpenMenu({ onOpen, openOnActivate = false, canOpen }: Options = {}): {
  onContextMenu: (e: React.MouseEvent, target: LinkTarget) => void;
  onKeyDown: (e: React.KeyboardEvent, target: LinkTarget) => void;
  /** Left click: navigate directly, same as choosing "Open" from the menu. */
  onClick: (e: React.MouseEvent, target: LinkTarget) => void;
  menu: React.ReactNode;
} {
  const [state, setState] = useState<OpenState | null>(null);

  const onContextMenu = useCallback((e: React.MouseEvent, target: LinkTarget) => {
    e.preventDefault();
    e.stopPropagation();
    setState({ target, position: { top: e.clientY, left: e.clientX } });
  }, []);

  const onClick = useCallback(
    (e: React.MouseEvent, target: LinkTarget) => {
      if (!onOpen || (canOpen && !canOpen(target))) return;
      e.preventDefault();
      e.stopPropagation();
      onOpen(target);
    },
    [onOpen, canOpen]
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent, target: LinkTarget) => {
      const isMenuKey = e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey);
      const isActivateKey = openOnActivate && (e.key === 'Enter' || e.key === ' ');
      if (!isMenuKey && !isActivateKey) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      setState({ target, position: { top: rect.bottom, left: rect.left } });
    },
    [openOnActivate]
  );

  const close = useCallback(() => {
    setState(null);
  }, []);

  const menu =
    state === null ? null : (
      <LinkOpenMenu
        target={state.target}
        onOpen={canOpen && !canOpen(state.target) ? undefined : onOpen}
        onDone={close}
        position={state.position}
      />
    );

  return { onContextMenu, onKeyDown, onClick, menu };
}

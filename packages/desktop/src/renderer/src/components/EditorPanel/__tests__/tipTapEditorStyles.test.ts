/**
 * TipTap Editor Styles Tests
 *
 * Tests for the editor styles function, particularly max-width constraints
 * and conditional strikethrough styling.
 */

import { createTheme } from '@mui/material';
import { getTipTapEditorStyles, EDITOR_MAX_WIDTH } from '../tipTapEditorStyles';

describe('getTipTapEditorStyles', () => {
  const lightTheme = createTheme({ palette: { mode: 'light' } });
  const darkTheme = createTheme({ palette: { mode: 'dark' } });

  /**
   * Walk a nested CSS-in-JS style object by matching key fragments.
   * Each segment is matched against object keys using `includes()`,
   * so you can write e.g. 'taskItem' instead of '& li[data-type="taskItem"]'.
   */
  function resolveStylePath(
    styles: Record<string, unknown>,
    ...segments: string[]
  ): Record<string, unknown> | undefined {
    let current: Record<string, unknown> | undefined = styles;
    for (const segment of segments) {
      if (!current) return undefined;
      const key = Object.keys(current).find((k) => k.includes(segment));
      if (!key) return undefined;
      current = current[key] as Record<string, unknown> | undefined;
    }
    return current;
  }

  function getTaskItemContentStyles(
    styles: Record<string, unknown>,
    checkedState: 'checked' | 'nope'
  ): Record<string, unknown> | undefined {
    return resolveStylePath(styles, 'ProseMirror', 'taskItem', `"${checkedState}"`, 'task-content');
  }

  function getTaskItemCheckboxStyles(
    styles: Record<string, unknown>,
    checkedState: 'checked' | 'nope'
  ): Record<string, unknown> | undefined {
    return resolveStylePath(
      styles,
      'ProseMirror',
      'taskItem',
      `"${checkedState}"`,
      'task-checkbox'
    );
  }

  describe('EDITOR_MAX_WIDTH constant', () => {
    it('exports EDITOR_MAX_WIDTH constant', () => {
      expect(EDITOR_MAX_WIDTH).toBeDefined();
      expect(typeof EDITOR_MAX_WIDTH).toBe('number');
      expect(EDITOR_MAX_WIDTH).toBeGreaterThan(0);
    });

    it('has a reasonable value for reading width', () => {
      // Should be between 600-900px for comfortable reading
      expect(EDITOR_MAX_WIDTH).toBeGreaterThanOrEqual(600);
      expect(EDITOR_MAX_WIDTH).toBeLessThanOrEqual(900);
    });
  });

  describe('ProseMirror max-width styles', () => {
    it('applies max-width to ProseMirror element in light theme', () => {
      const styles = getTipTapEditorStyles(lightTheme) as Record<string, unknown>;
      const proseMirrorStyles = resolveStylePath(styles, 'ProseMirror');

      expect(proseMirrorStyles).toBeDefined();
      expect(proseMirrorStyles!['maxWidth']).toBe(EDITOR_MAX_WIDTH);
    });

    it('applies max-width to ProseMirror element in dark theme', () => {
      const styles = getTipTapEditorStyles(darkTheme) as Record<string, unknown>;
      const proseMirrorStyles = resolveStylePath(styles, 'ProseMirror');

      expect(proseMirrorStyles).toBeDefined();
      expect(proseMirrorStyles!['maxWidth']).toBe(EDITOR_MAX_WIDTH);
    });

    it('centers ProseMirror content with auto margins', () => {
      const styles = getTipTapEditorStyles(lightTheme) as Record<string, unknown>;
      const proseMirrorStyles = resolveStylePath(styles, 'ProseMirror')!;

      expect(proseMirrorStyles['marginLeft']).toBe('auto');
      expect(proseMirrorStyles['marginRight']).toBe('auto');
    });
  });

  describe('root layout (toolbar pinning, GitHub #32)', () => {
    it('fills remaining space in the flex column instead of height:100%', () => {
      const styles = getTipTapEditorStyles(lightTheme) as Record<string, unknown>;

      // height:100% next to the breadcrumb overflows the pane and lets the
      // pane scroll, moving the toolbar out of view.
      expect(styles['height']).toBeUndefined();
      expect(styles['flex']).toBe(1);
      expect(styles['minHeight']).toBe(0);
    });

    it('sizes to content in sticky-toolbar mode (outer container scrolls)', () => {
      const styles = getTipTapEditorStyles(lightTheme, { stickyToolbar: true }) as Record<
        string,
        unknown
      >;

      expect(styles['height']).toBeUndefined();
      expect(styles['flex']).toBeUndefined();
      expect(styles['minHeight']).toBeUndefined();
    });
  });

  describe('strikethrough option', () => {
    it('applies strikethrough to checked items by default', () => {
      const styles = getTipTapEditorStyles(lightTheme) as Record<string, unknown>;
      const contentStyles = getTaskItemContentStyles(styles, 'checked');

      expect(contentStyles).toBeDefined();
      expect(contentStyles?.['textDecoration']).toBe('line-through');
      expect(contentStyles?.['opacity']).toBeUndefined();
    });

    it('applies strikethrough to nope items by default', () => {
      const styles = getTipTapEditorStyles(lightTheme) as Record<string, unknown>;
      const contentStyles = getTaskItemContentStyles(styles, 'nope');

      expect(contentStyles).toBeDefined();
      expect(contentStyles?.['textDecoration']).toBe('line-through');
      expect(contentStyles?.['opacity']).toBeUndefined();
    });

    it('applies strikethrough when explicitly enabled', () => {
      const styles = getTipTapEditorStyles(lightTheme, {
        strikethroughEnabled: true,
      }) as Record<string, unknown>;

      const checkedStyles = getTaskItemContentStyles(styles, 'checked');
      expect(checkedStyles?.['textDecoration']).toBe('line-through');
      expect(checkedStyles?.['opacity']).toBeUndefined();

      const nopeStyles = getTaskItemContentStyles(styles, 'nope');
      expect(nopeStyles?.['textDecoration']).toBe('line-through');
      expect(nopeStyles?.['opacity']).toBeUndefined();
    });

    it('removes strikethrough when disabled', () => {
      const styles = getTipTapEditorStyles(lightTheme, {
        strikethroughEnabled: false,
      }) as Record<string, unknown>;

      const checkedStyles = getTaskItemContentStyles(styles, 'checked');
      expect(checkedStyles?.['textDecoration']).toBe('none');
      expect(checkedStyles?.['opacity']).toBe(1);

      const nopeStyles = getTaskItemContentStyles(styles, 'nope');
      expect(nopeStyles?.['textDecoration']).toBe('none');
      expect(nopeStyles?.['opacity']).toBe(1);
    });

    it('keeps checkbox colors when strikethrough is disabled', () => {
      const styles = getTipTapEditorStyles(lightTheme, {
        strikethroughEnabled: false,
      }) as Record<string, unknown>;

      // The checkbox itself should still have its color
      const checkedCheckbox = getTaskItemCheckboxStyles(styles, 'checked');
      expect(checkedCheckbox?.['backgroundColor']).toBe(lightTheme.palette.success.main);

      const nopeCheckbox = getTaskItemCheckboxStyles(styles, 'nope');
      expect(nopeCheckbox?.['backgroundColor']).toBe(lightTheme.palette.error.main);
    });
  });
  describe('wideMode option', () => {
    it('omits maxWidth on .ProseMirror when wideMode is true', () => {
      const styles = getTipTapEditorStyles(lightTheme, { wideMode: true }) as Record<
        string,
        unknown
      >;
      const proseMirrorStyles = resolveStylePath(styles, 'ProseMirror');
      expect(proseMirrorStyles).toBeDefined();
      expect(proseMirrorStyles!['maxWidth']).toBeUndefined();
    });

    it('keeps EDITOR_MAX_WIDTH when wideMode is false or unset', () => {
      const unset = getTipTapEditorStyles(lightTheme) as Record<string, unknown>;
      const off = getTipTapEditorStyles(lightTheme, { wideMode: false }) as Record<string, unknown>;
      expect(resolveStylePath(unset, 'ProseMirror')!['maxWidth']).toBe(EDITOR_MAX_WIDTH);
      expect(resolveStylePath(off, 'ProseMirror')!['maxWidth']).toBe(EDITOR_MAX_WIDTH);
    });
  });
});

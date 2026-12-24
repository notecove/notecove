/**
 * TipTap Editor Styles
 *
 * ProseMirror CSS-in-JS styles for the TipTap editor component.
 * Extracted from TipTapEditor.tsx for maintainability.
 */

import type { Theme, SxProps } from '@mui/material';
import { getCodeBlockStyles } from './codeBlockTheme';

/**
 * Maximum width for editor content, similar to Google Docs / Dropbox Paper.
 * Content will be centered when the container is wider than this value.
 * Exported so EditorToolbar can use the same constraint.
 */
export const EDITOR_MAX_WIDTH = 750;

/**
 * Options for editor styles
 */
interface TipTapEditorStyleOptions {
  /** Whether to apply strikethrough to completed checkbox items (default: true) */
  strikethroughEnabled?: boolean;
  /** CSS font-family value for body text (default: inherit from theme) */
  fontFamily?: string;
  /**
   * When true, omits `height: 100%` so the editor grows to fit its content
   * rather than filling a fixed-height parent. Used when the editor is embedded
   * in a scroll container (task detail panel) so content flows into the outer
   * scroll instead of creating an inner scroll layer beneath the sticky toolbar.
   */
  stickyToolbar?: boolean;
  /** When true, removes the max-width cap so the editor fills the pane (wide page mode). */
  wideMode?: boolean;
}

/**
 * Returns the complete sx styles for the TipTapEditor outer Box container.
 * Includes all ProseMirror styling for the editor content.
 *
 * @param theme - MUI theme object
 * @param options - Optional style options
 * @returns SxProps style object for the editor container
 */
export function getTipTapEditorStyles(
  theme: Theme,
  options?: TipTapEditorStyleOptions
): SxProps<Theme> {
  const {
    strikethroughEnabled = true,
    fontFamily,
    stickyToolbar = false,
    wideMode = false,
  } = options ?? {};

  // Styles for completed checkbox content (checked and nope states)
  const completedContentStyles = strikethroughEnabled
    ? {
        textDecoration: 'line-through',
        // No opacity dimming: it pushes text.secondary below 4.5:1 contrast (WCAG 1.4.3)
        color: theme.palette.text.secondary,
      }
    : {
        textDecoration: 'none',
        opacity: 1,
      };
  return {
    // In sticky-toolbar mode the editor is embedded in an external scroll
    // container and must grow to fit its content rather than filling a fixed
    // parent. Omitting height:100% lets ProseMirror content flow into the
    // outer scroll so nothing creates an inner scroll layer under the toolbar.
    //
    // In the normal (non-sticky) mode the editor is a flex child of EditorPanel's
    // column, below the breadcrumb/banners. It must fill the *remaining* space
    // (flex: 1, minHeight: 0) rather than height:100%, which overflows the pane
    // by the breadcrumb's height and lets caret scrolling move the toolbar
    // out of view (GitHub #32).
    ...(stickyToolbar ? {} : { flex: 1, minHeight: 0 }),
    display: 'flex',
    flexDirection: 'column',
    position: 'relative',
    '& .ProseMirror': {
      minHeight: '100%',
      outline: 'none',
      // Scroll-past-end: allow the last line to be scrolled well into view,
      // even when it wraps beyond the editor width. Without this, wrapped
      // last lines can't be reached via mouse wheel scroll.
      paddingBottom: '50vh',
      // Custom font family for body text (if set)
      ...(fontFamily && { fontFamily }),
      // Preserve tab characters and multiple spaces while still allowing text wrap
      whiteSpace: 'pre-wrap',
      // Max-width constraint for comfortable reading (like Google Docs / Dropbox Paper)
      // Wide page mode removes the cap so content fills the pane
      ...(wideMode ? {} : { maxWidth: EDITOR_MAX_WIDTH }),
      marginLeft: 'auto',
      marginRight: 'auto',
      '& h1': {
        fontSize: '2em',
        fontWeight: 600,
        marginTop: 2,
        marginBottom: 1,
      },
      '& h2': {
        fontSize: '1.5em',
        fontWeight: 600,
        marginTop: 1.5,
        marginBottom: 0.75,
      },
      '& h3': {
        fontSize: '1.25em',
        fontWeight: 600,
        marginTop: 1.25,
        marginBottom: 0.5,
      },
      '& p': {
        marginBottom: 0,
        marginTop: 0,
      },
      '& ul, & ol': {
        paddingLeft: 2,
        marginBottom: 1,
      },
      // Inline code (not in code blocks)
      '& code': {
        backgroundColor: 'action.hover',
        padding: '2px 4px',
        borderRadius: 0.5,
        fontSize: '0.9em',
      },
      // Code block styles with syntax highlighting (One Dark/One Light theme)
      ...getCodeBlockStyles(theme.palette.mode === 'dark'),
      '& blockquote': {
        borderLeft: '4px solid',
        borderColor: 'primary.main',
        paddingLeft: 2,
        marginLeft: 0,
        fontStyle: 'italic',
        color: 'text.secondary',
      },
      // Hashtag styling
      '& .hashtag': {
        color: theme.palette.primary.main,
        fontWeight: 500,
        cursor: 'pointer',
        textDecoration: 'none',
        '&:hover': {
          textDecoration: 'underline',
        },
      },
      // Date chip styling (YYYY-MM-DD dates)
      // Uses normal text color but with chip background
      // Inherits font-weight, font-style, text-decoration from parent to support marks (bold, italic, etc.)
      '& .date-chip': {
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)',
        color: theme.palette.text.primary,
        padding: '2px 6px',
        borderRadius: '4px',
        cursor: 'pointer',
        // Inherit font styles to allow marks (bold, italic, underline, strike) to show through
        fontWeight: 'inherit',
        fontStyle: 'inherit',
        textDecoration: 'inherit',
        transition: 'background-color 0.15s ease',
        '&:hover': {
          backgroundColor:
            theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.1)',
        },
      },
      // Timestamp chip styling (HH:mm:ss and YYYY-MM-DDTHH:mm:ss — not clickable)
      '& .timestamp-chip': {
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)',
        color: theme.palette.text.primary,
        padding: '2px 6px',
        borderRadius: '4px',
        // Inherit font styles to allow marks (bold, italic, underline, strike) to show through
        fontWeight: 'inherit',
        fontStyle: 'inherit',
        textDecoration: 'inherit',
      },
      // Mention chip styling (user @mentions)
      // Inherits font-weight, font-style, text-decoration from parent to support marks (bold, italic, etc.)
      '& .mention-chip': {
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(144, 202, 249, 0.16)' : 'rgba(25, 118, 210, 0.08)',
        color: theme.palette.text.primary,
        padding: '2px 6px',
        borderRadius: '4px',
        cursor: 'pointer',
        // Inherit font styles to allow marks (bold, italic, underline, strike) to show through
        fontWeight: 'inherit',
        fontStyle: 'inherit',
        textDecoration: 'inherit',
        whiteSpace: 'nowrap',
        transition: 'background-color 0.15s ease',
        '&:hover': {
          backgroundColor:
            theme.palette.mode === 'dark'
              ? 'rgba(144, 202, 249, 0.24)'
              : 'rgba(25, 118, 210, 0.16)',
        },
        // Hide the handle prefix, show only display name
        '& .mention-handle-hidden': {
          display: 'none',
        },
      },
      // Comment highlight styling
      '& .comment-highlight': {
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(255, 213, 79, 0.25)' : 'rgba(255, 213, 79, 0.4)',
        borderBottom: `2px solid ${theme.palette.warning.main}`,
        cursor: 'pointer',
        transition: 'background-color 0.2s ease',
        '&:hover': {
          backgroundColor:
            theme.palette.mode === 'dark' ? 'rgba(255, 213, 79, 0.35)' : 'rgba(255, 213, 79, 0.5)',
        },
        // Active/selected comment
        '&.comment-active': {
          backgroundColor:
            theme.palette.mode === 'dark' ? 'rgba(255, 213, 79, 0.45)' : 'rgba(255, 213, 79, 0.6)',
        },
        // Resolved comment — hide the highlight (restored when unresolving)
        '&.comment-resolved': {
          backgroundColor: 'transparent !important',
          borderBottom: 'none !important',
          cursor: 'text',
          pointerEvents: 'none',
        },
        // Overlapping comments - nested highlights get progressively darker
        '& .comment-highlight': {
          backgroundColor:
            theme.palette.mode === 'dark' ? 'rgba(255, 193, 7, 0.35)' : 'rgba(255, 193, 7, 0.5)',
          // Third level overlap (rare but possible)
          '& .comment-highlight': {
            backgroundColor:
              theme.palette.mode === 'dark' ? 'rgba(255, 160, 0, 0.45)' : 'rgba(255, 160, 0, 0.6)',
          },
        },
      },
      // Inter-note link styling (complementary to tags - use secondary color)
      '& .inter-note-link': {
        color: theme.palette.secondary.main,
        fontWeight: 500,
        cursor: 'pointer',
        textDecoration: 'none',
        borderBottom: `1px dotted ${theme.palette.secondary.main}`,
        '&:hover': {
          textDecoration: 'underline',
          borderBottomStyle: 'solid',
        },
      },
      // Broken inter-note link styling (note doesn't exist or is deleted)
      '& .inter-note-link-broken': {
        color: theme.palette.error.main,
        fontWeight: 500,
        cursor: 'not-allowed',
        textDecoration: 'line-through',
        borderBottom: `1px dotted ${theme.palette.error.main}`,
      },
      // Broken heading link styling (note exists but heading doesn't)
      // Uses warning color and dashed underline to distinguish from broken note links
      '& .inter-note-link-heading-broken': {
        color: theme.palette.warning.dark,
        fontWeight: 500,
        cursor: 'pointer',
        textDecoration: 'none',
        borderBottom: `1px dashed ${theme.palette.warning.main}`,
        '&:hover': {
          textDecoration: 'underline',
          borderBottomStyle: 'solid',
        },
      },
      // Emoji styling
      '& .emoji': {
        display: 'inline-block',
        verticalAlign: 'middle',
        fontSize: '1.25em',
        lineHeight: '1',
        margin: '0 0.05em',
      },
      '& .emoji-unicode': {
        // Unicode emojis render as native text - just need sizing
        fontFamily:
          'Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, Android Emoji, EmojiSymbols',
      },
      '& .emoji-custom': {
        // Custom emojis render as images
        width: '1.25em',
        height: '1.25em',
        objectFit: 'contain',
      },
      '& .emoji-animated': {
        // Animated emojis (WebP, SVG with animation, etc.)
        // Animations can be disabled via .disable-animations class on parent
      },
      '& .emoji-hidden': {
        // Hide the original :shortcode: text when rendered as emoji.
        // Using font-size: 0 instead of display: none because display: none
        // breaks contenteditable — browsers can't handle cursor placement
        // near invisible elements and may duplicate content on keypress.
        fontSize: 0,
        lineHeight: 0,
        letterSpacing: '-0.5em',
        color: 'transparent',
        overflow: 'hidden',
        display: 'inline',
        width: 0,
        caretColor: 'transparent',
      },
      '& .emoji-error': {
        // Fallback styling when emoji image fails to load
        color: theme.palette.error.main,
        fontStyle: 'italic',
      },
      // Disable emoji animations when preference is set
      '&.disable-animations .emoji-animated': {
        animationPlayState: 'paused !important',
      },
      // Hide the original [[note-id]] text when displaying title
      // Using font-size: 0 instead of display: none to keep the element in document flow.
      // This prevents scroll jumping when cursor moves through the hidden text,
      // because the browser can still calculate cursor positions correctly.
      '& .inter-note-link-hidden': {
        fontSize: 0,
        letterSpacing: 0,
        lineHeight: 0,
        color: 'transparent',
        caretColor: 'transparent',
      },
      // Task link styling - inline chips for [[T:PROJECT-abc]] syntax
      // Uses CSS custom property --task-state-color for dynamic state coloring
      '& .task-link': {
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 8px',
        borderRadius: '4px',
        border: '1px solid',
        borderColor: 'var(--task-state-color, ' + theme.palette.divider + ')',
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.03)',
        fontSize: '0.9em',
        cursor: 'pointer',
        textDecoration: 'none',
        color: theme.palette.text.primary,
        transition: 'background-color 0.15s ease, border-color 0.15s ease',
        verticalAlign: 'middle',
        whiteSpace: 'nowrap',
        maxWidth: '400px',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        '&:hover': {
          backgroundColor:
            theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.06)',
        },
        '&:focus': {
          outline: `2px solid ${theme.palette.primary.main}`,
          outlineOffset: '1px',
        },
      },
      // Task link loading state
      '& .task-link-loading': {
        opacity: 0.7,
        fontStyle: 'italic',
      },
      // Task link broken/deleted state
      '& .task-link-broken': {
        borderColor: theme.palette.error.main,
        color: theme.palette.error.main,
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(244, 67, 54, 0.1)' : 'rgba(244, 67, 54, 0.05)',
        cursor: 'not-allowed',
      },
      // Hide the original [[T:PROJECT-abc]] text when displaying chip
      '& .task-link-hidden': {
        fontSize: 0,
        letterSpacing: 0,
        lineHeight: 0,
        color: 'transparent',
      },
      // Search result highlighting for task link chips
      // Uses adjacent-sibling selector: hidden span gets link-search-result class,
      // the chip widget immediately follows it in the DOM.
      '& .task-link-hidden.link-search-result + .task-link': {
        boxShadow:
          theme.palette.mode === 'dark'
            ? '0 0 0 2px rgba(255, 235, 59, 0.6)'
            : '0 0 0 2px rgba(200, 180, 0, 0.7)',
      },
      '& .task-link-hidden.link-search-result-current + .task-link': {
        boxShadow: theme.palette.mode === 'dark' ? '0 0 0 3px #FFE000' : '0 0 0 3px #FFD600',
      },
      // Near-miss link warning state — looks like a link but has invalid ID
      '& .task-link-near-miss, & .note-link-near-miss': {
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 8px',
        borderRadius: '4px',
        border: '1px dashed',
        borderColor: theme.palette.warning.main,
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(255, 152, 0, 0.1)' : 'rgba(255, 152, 0, 0.08)',
        fontSize: '0.9em',
        cursor: 'pointer',
        color: theme.palette.warning.dark,
        verticalAlign: 'middle',
        whiteSpace: 'nowrap',
        maxWidth: '400px',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        '&:hover': {
          backgroundColor:
            theme.palette.mode === 'dark' ? 'rgba(255, 152, 0, 0.2)' : 'rgba(255, 152, 0, 0.15)',
        },
      },
      // Folder link styling - inline chips for [[F:folderId|path]] syntax
      '& .folder-link': {
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 8px',
        borderRadius: '4px',
        border: `1px solid ${theme.palette.divider}`,
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(88, 86, 214, 0.15)' : 'rgba(88, 86, 214, 0.08)',
        fontSize: '0.9em',
        cursor: 'pointer',
        textDecoration: 'none',
        color: theme.palette.mode === 'dark' ? '#af52de' : '#5856d6',
        transition: 'background-color 0.15s ease',
        verticalAlign: 'middle',
        whiteSpace: 'nowrap',
        maxWidth: '400px',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        '&:hover': {
          backgroundColor:
            theme.palette.mode === 'dark' ? 'rgba(88, 86, 214, 0.25)' : 'rgba(88, 86, 214, 0.15)',
        },
        '&:focus': {
          outline: `2px solid ${theme.palette.primary.main}`,
          outlineOffset: '1px',
        },
      },
      // Folder link loading state
      '& .folder-link--loading': {
        opacity: 0.7,
        fontStyle: 'italic',
      },
      // Folder link broken/deleted state
      '& .folder-link--broken': {
        borderColor: theme.palette.error.main,
        color: theme.palette.error.main,
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(244, 67, 54, 0.1)' : 'rgba(244, 67, 54, 0.05)',
        cursor: 'not-allowed',
      },
      // @citekey decoration — styled inline citation widget
      '& .citekey-decoration': {
        color: theme.palette.info.dark,
        fontStyle: 'italic',
        cursor: 'default',
        borderBottom: `1px dotted ${theme.palette.info.main}`,
      },
      // Hide the raw @citekey text when the decoration widget is shown
      // Using font-size: 0 instead of display: none to keep cursor positions correct
      '& .citekey-hidden': {
        fontSize: 0,
        letterSpacing: 0,
        lineHeight: 0,
        color: 'transparent',
        caretColor: 'transparent',
      },
      // Hide the original [[F:folderId|path]] text when displaying chip
      '& .folder-link-hidden': {
        fontSize: 0,
        letterSpacing: 0,
        lineHeight: 0,
        color: 'transparent',
      },
      // Search result highlighting for note link chips (same approach as task links)
      '& .inter-note-link-hidden.link-search-result + .inter-note-link': {
        boxShadow:
          theme.palette.mode === 'dark'
            ? '0 0 0 2px rgba(255, 235, 59, 0.6)'
            : '0 0 0 2px rgba(200, 180, 0, 0.7)',
      },
      '& .inter-note-link-hidden.link-search-result-current + .inter-note-link': {
        boxShadow: theme.palette.mode === 'dark' ? '0 0 0 3px #FFE000' : '0 0 0 3px #FFD600',
      },
      // Heading target highlight - shown when navigating to a heading via link
      '& .heading-target-highlight': {
        backgroundColor:
          theme.palette.mode === 'dark'
            ? 'rgba(255, 235, 59, 0.25)' // Yellow highlight for dark mode
            : 'rgba(255, 235, 59, 0.4)', // Yellow highlight for light mode
        borderRadius: '4px',
        transition: 'background-color 0.5s ease-out',
        // Animation to fade out the highlight
        animation: 'heading-highlight-fade 2s ease-out forwards',
        '@keyframes heading-highlight-fade': {
          '0%': {
            backgroundColor:
              theme.palette.mode === 'dark'
                ? 'rgba(255, 235, 59, 0.25)'
                : 'rgba(255, 235, 59, 0.4)',
          },
          '100%': {
            backgroundColor: 'transparent',
          },
        },
      },
      // Web link styling (external http/https links)
      // Blue and underlined to distinguish from internal links (which are dotted)
      '& a.web-link': {
        color: theme.palette.info.main,
        textDecoration: 'underline',
        cursor: 'pointer',
        '&:hover': {
          color: theme.palette.info.dark,
          textDecoration: 'underline',
        },
        '&:visited': {
          color: theme.palette.info.main,
        },
      },
      // Link chip styling (compact pill for links in headings, lists, etc.)
      '& .link-chip': {
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 8px',
        borderRadius: '12px',
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)',
        fontSize: '0.9em',
        cursor: 'pointer',
        textDecoration: 'none',
        color: theme.palette.text.primary,
        transition: 'background-color 0.15s ease',
        verticalAlign: 'middle',
        '&:hover': {
          backgroundColor:
            theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.1)',
        },
        '&:focus': {
          outline: `2px solid ${theme.palette.primary.main}`,
          outlineOffset: '1px',
        },
      },
      '& .link-chip--loading': {
        opacity: 0.7,
      },
      // Shown when the chip's text range is selected (e.g. after first Backspace press)
      '& .link-chip--selected': {
        outline: `2px solid ${theme.palette.primary.main}`,
        outlineOffset: '1px',
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.10)',
      },
      '& .link-chip-favicon': {
        width: '14px',
        height: '14px',
        marginRight: '4px',
        borderRadius: '2px',
        flexShrink: 0,
      },
      '& .link-chip-icon': {
        width: '14px',
        height: '14px',
        marginRight: '4px',
        flexShrink: 0,
        color: theme.palette.text.secondary,
      },
      '& .link-chip-spinner': {
        animation: 'link-chip-spin 1s linear infinite',
      },
      '@keyframes link-chip-spin': {
        from: { transform: 'rotate(0deg)' },
        to: { transform: 'rotate(360deg)' },
      },
      '& .link-chip-spinner-circle': {
        stroke: theme.palette.primary.main,
      },
      '& .link-chip-title': {
        // Allow full title display, only truncate on very long content
        maxWidth: '600px',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      },
      // Copy button for link chips - hidden by default, shown on hover
      '& .link-chip-copy': {
        display: 'none',
        alignItems: 'center',
        justifyContent: 'center',
        width: '18px',
        height: '18px',
        marginLeft: '4px',
        padding: 0,
        border: 'none',
        borderRadius: '4px',
        backgroundColor: 'transparent',
        color: theme.palette.text.secondary,
        cursor: 'pointer',
        flexShrink: 0,
        transition: 'color 0.15s ease, background-color 0.15s ease',
        '& svg': {
          width: '12px',
          height: '12px',
        },
        '&:hover': {
          backgroundColor:
            theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)',
          color: theme.palette.text.primary,
        },
        '&:active': {
          backgroundColor:
            theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.12)',
        },
      },
      // Show copy button on chip hover
      '& .link-chip:hover .link-chip-copy': {
        display: 'inline-flex',
      },
      // Copied state for copy button
      '& .link-chip-copy--copied': {
        color: `${theme.palette.success.main} !important`,
      },
      // Hidden web link text (when displaying as chip or unfurl)
      // Using font-size: 0 to keep element in document flow for cursor positioning
      // Uses !important to override link-specific styles (a.web-link has higher specificity)
      '& .web-link-hidden': {
        fontSize: '0 !important',
        letterSpacing: '0 !important',
        lineHeight: '0 !important',
        color: 'transparent !important',
        textDecoration: 'none !important',
        caretColor: 'transparent !important',
      },
      // OEmbedUnfurl wrapper - block-level link preview cards
      '& .oembed-unfurl-wrapper': {
        margin: '8px 0',
        // Selected state
        '&.ProseMirror-selectednode .oembed-unfurl-container > div': {
          borderColor: theme.palette.primary.main,
          boxShadow: `0 0 0 2px ${theme.palette.primary.main}25`,
        },
      },
      '& .oembed-unfurl-container': {
        width: '100%',
      },
      // NotecoveImage styling - all images are block-level and centered
      '& figure.notecove-image': {
        margin: '16px 0',
        padding: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        width: '100%',
        // Selected state
        '&.ProseMirror-selectednode': {
          outline: `2px solid ${theme.palette.primary.main}`,
          outlineOffset: '4px',
          borderRadius: '4px',
        },
      },
      '& .notecove-image-container': {
        position: 'relative',
        display: 'inline-flex',
        justifyContent: 'center',
        alignItems: 'center',
        minHeight: '100px',
        minWidth: '100px',
        backgroundColor: theme.palette.action.hover,
        borderRadius: '4px',
        overflow: 'hidden',
      },
      '& .notecove-image-element': {
        maxWidth: '100%',
        height: 'auto',
        display: 'block',
        borderRadius: '4px',
      },
      '& .notecove-image-loading': {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '8px',
        padding: '24px',
        color: theme.palette.text.secondary,
        fontSize: '0.875rem',
      },
      '& .notecove-image-spinner': {
        width: '24px',
        height: '24px',
        animation: 'notecove-spin 1s linear infinite',
      },
      '& .notecove-spinner-circle': {
        stroke: theme.palette.primary.main,
        strokeLinecap: 'round',
        strokeDasharray: '50 50',
      },
      '@keyframes notecove-spin': {
        from: { transform: 'rotate(0deg)' },
        to: { transform: 'rotate(360deg)' },
      },
      '& .notecove-image-error': {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '8px',
        padding: '24px',
        color: theme.palette.error.main,
        fontSize: '0.875rem',
      },
      '& .notecove-image-broken': {
        width: '32px',
        height: '32px',
        color: theme.palette.error.main,
      },
      '& .notecove-image-error-id': {
        fontSize: '0.75rem',
        fontFamily: 'monospace',
        color: theme.palette.text.disabled,
        marginTop: '4px',
      },
      '& .notecove-image-caption': {
        marginTop: '8px',
        fontSize: '0.875rem',
        color: theme.palette.text.secondary,
        fontStyle: 'italic',
        textAlign: 'center',
        maxWidth: '100%',
      },
      // Dev-mode tooltip (only visible in development)
      '& .notecove-image-dev-tooltip': {
        position: 'absolute',
        bottom: '100%',
        left: '50%',
        transform: 'translateX(-50%)',
        marginBottom: '8px',
        padding: '8px 12px',
        backgroundColor: 'rgba(0, 0, 0, 0.85)',
        color: '#fff',
        fontSize: '0.6875rem',
        fontFamily: 'monospace',
        borderRadius: '4px',
        whiteSpace: 'nowrap',
        zIndex: 1000,
        pointerEvents: 'none',
        boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
      },
      '& .notecove-dev-tooltip-row': {
        padding: '2px 0',
        '& strong': {
          color: '#8be9fd',
          marginRight: '8px',
        },
      },
      // Resize handles container - only visible when image is selected
      '& .notecove-image-resize-handles': {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        pointerEvents: 'none',
        opacity: 0,
        transition: 'opacity 0.15s ease',
      },
      // Show resize handles when image is selected
      '& figure.notecove-image.ProseMirror-selectednode .notecove-image-resize-handles': {
        opacity: 1,
      },
      // Individual resize handle
      '& .notecove-image-resize-handle': {
        position: 'absolute',
        width: '12px',
        height: '12px',
        backgroundColor: theme.palette.primary.main,
        border: `2px solid ${theme.palette.background.paper}`,
        borderRadius: '2px',
        pointerEvents: 'auto',
        boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
        transition: 'transform 0.1s ease',
        '&:hover': {
          transform: 'scale(1.2)',
        },
      },
      // Corner positions
      '& .notecove-image-resize-handle--nw': {
        top: '-6px',
        left: '-6px',
        cursor: 'nw-resize',
      },
      '& .notecove-image-resize-handle--ne': {
        top: '-6px',
        right: '-6px',
        cursor: 'ne-resize',
      },
      '& .notecove-image-resize-handle--sw': {
        bottom: '-6px',
        left: '-6px',
        cursor: 'sw-resize',
      },
      '& .notecove-image-resize-handle--se': {
        bottom: '-6px',
        right: '-6px',
        cursor: 'se-resize',
      },
      // Resize dimension tooltip
      '& .notecove-image-resize-tooltip': {
        position: 'absolute',
        bottom: '100%',
        left: '50%',
        transform: 'translateX(-50%)',
        marginBottom: '8px',
        padding: '4px 8px',
        backgroundColor: 'rgba(0, 0, 0, 0.85)',
        color: '#fff',
        fontSize: '0.75rem',
        fontFamily: 'monospace',
        borderRadius: '4px',
        whiteSpace: 'nowrap',
        zIndex: 1001,
        pointerEvents: 'none',
      },
      // Resizing state - show cursor and prevent selection
      '& figure.notecove-image--resizing': {
        userSelect: 'none',
        cursor: 'nw-resize',
        '& *': {
          cursor: 'inherit',
        },
      },
      // Linked image indicator - subtle border and link icon
      '& figure.notecove-image--linked': {
        '& .notecove-image-container': {
          position: 'relative',
          '&::after': {
            content: '"\\1F517"', // Link emoji
            position: 'absolute',
            top: '8px',
            right: '8px',
            fontSize: '1rem',
            backgroundColor: 'rgba(0, 0, 0, 0.6)',
            borderRadius: '4px',
            padding: '2px 6px',
            opacity: 0.8,
            pointerEvents: 'none',
          },
        },
        '& .notecove-image-element': {
          outline: `2px solid ${theme.palette.info.main}`,
          outlineOffset: '-2px',
        },
      },
      // NotecovePDF styling
      '& .notecove-pdf': {
        margin: '16px 0',
        padding: '12px',
        display: 'flex',
        alignItems: 'flex-start',
        gap: '12px',
        backgroundColor: theme.palette.action.hover,
        borderRadius: '8px',
        border: `1px solid ${theme.palette.divider}`,
        cursor: 'pointer',
        transition: 'all 0.2s ease',
        '&:hover': {
          backgroundColor: theme.palette.action.selected,
          borderColor: theme.palette.primary.main,
        },
        '&.ProseMirror-selectednode': {
          outline: `2px solid ${theme.palette.primary.main}`,
          outlineOffset: '2px',
        },
      },
      '& .notecove-pdf-container': {
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        width: '100%',
      },
      '& .notecove-pdf-thumbnail': {
        flexShrink: 0,
        width: '80px',
        height: '80px',
        backgroundColor: theme.palette.background.paper,
        borderRadius: '4px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        border: `1px solid ${theme.palette.divider}`,
      },
      '& .notecove-pdf-thumbnail-image': {
        width: '100%',
        height: '100%',
        objectFit: 'cover',
      },
      '& .notecove-pdf-thumbnail-placeholder': {
        color: theme.palette.text.secondary,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      },
      '& .notecove-pdf-error': {
        color: theme.palette.error.main,
        fontSize: '0.75rem',
        textAlign: 'center',
        padding: '8px',
      },
      '& .notecove-pdf-info': {
        flex: 1,
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: '4px',
      },
      '& .notecove-pdf-filename': {
        fontSize: '0.9375rem',
        fontWeight: 500,
        color: theme.palette.text.primary,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      },
      '& .notecove-pdf-pages': {
        fontSize: '0.8125rem',
        color: theme.palette.text.secondary,
      },
      // NotecoveVideo styling
      '& .notecove-video': {
        margin: '16px 0',
        '&.ProseMirror-selectednode': {
          '& .notecove-video-player-container': {
            outline: `2px solid ${theme.palette.primary.main}`,
            outlineOffset: '2px',
            borderRadius: '8px',
          },
        },
      },
      '& .notecove-video-container': {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
      },
      '& .notecove-video-player-container': {
        maxWidth: '100%',
      },
      '& .notecove-video-error': {
        padding: '32px',
        backgroundColor: theme.palette.action.hover,
        borderRadius: '8px',
        border: `1px solid ${theme.palette.divider}`,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '8px',
        color: theme.palette.error.main,
      },
      '& .notecove-video-error-text': {
        fontSize: '0.875rem',
        fontWeight: 500,
      },
      // NotecoveFile styling
      '& .notecove-file': {
        margin: '8px 0',
        padding: '10px 14px',
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        backgroundColor: theme.palette.action.hover,
        borderRadius: '8px',
        border: `1px solid ${theme.palette.divider}`,
        cursor: 'pointer',
        transition: 'all 0.2s ease',
        userSelect: 'none',
        '&:hover': {
          backgroundColor: theme.palette.action.selected,
          borderColor: theme.palette.primary.main,
        },
        '&.ProseMirror-selectednode': {
          outline: `2px solid ${theme.palette.primary.main}`,
          outlineOffset: '2px',
        },
      },
      '& .notecove-file-icon': {
        fontSize: '1.5rem',
        lineHeight: 1,
        flexShrink: 0,
      },
      '& .notecove-file-info': {
        display: 'flex',
        flexDirection: 'column',
        gap: '2px',
        minWidth: 0,
      },
      '& .notecove-file-filename': {
        fontSize: '0.9375rem',
        fontWeight: 500,
        color: theme.palette.text.primary,
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      },
      '& .notecove-file-size': {
        fontSize: '0.8125rem',
        color: theme.palette.text.secondary,
      },
      // Table styling
      // TipTap v3 wraps resizable tables in a div.tableWrapper
      '& .tableWrapper': {
        overflowX: 'auto',
      },
      '& table': {
        borderCollapse: 'collapse',
        width: '100%',
        margin: '16px 0',
        tableLayout: 'fixed',
        overflow: 'hidden',
        borderRadius: '4px',
        border: `1px solid ${theme.palette.divider}`,
      },
      '& table td, & table th': {
        border: `1px solid ${theme.palette.divider}`,
        padding: '8px 12px',
        textAlign: 'left',
        verticalAlign: 'top',
        position: 'relative',
        minWidth: '50px',
        boxSizing: 'border-box',
        '& > p': {
          margin: 0,
        },
      },
      '& table th': {
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.04)',
        fontWeight: 600,
      },
      '& table tr:hover': {
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.02)' : 'rgba(0, 0, 0, 0.02)',
      },
      // Selected cell styling
      '& table .selectedCell': {
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(25, 118, 210, 0.2)' : 'rgba(25, 118, 210, 0.1)',
      },
      '& table .selectedCell::after': {
        content: '""',
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        border: `2px solid ${theme.palette.primary.main}`,
        pointerEvents: 'none',
      },
      // Column resize handle — only present in DOM while hovering within handleWidth (5px)
      // of a column boundary; inserted by the columnResizing plugin as a Decoration.widget.
      // right: -2px straddles the cell's right border (TipTap's canonical position).
      // overflow: hidden on <table> does NOT clip absolute children of <td> in Chromium,
      // so the handle is visible despite the table overflow setting.
      '& .column-resize-handle': {
        position: 'absolute',
        right: '-2px',
        top: 0,
        bottom: 0,
        width: '4px',
        backgroundColor: theme.palette.primary.main,
        opacity: 0.8,
        pointerEvents: 'none',
        zIndex: 20,
      },
      // Table selected state
      '& table.ProseMirror-selectednode': {
        outline: `2px solid ${theme.palette.primary.main}`,
        outlineOffset: '2px',
      },
      // Resize cursor when dragging — the plugin adds resize-cursor to .ProseMirror.
      // Use !important because Electron's UA stylesheet sets cursor:text on contenteditable
      // elements with higher effective priority than author styles in some Chromium builds.
      '& .ProseMirror.resize-cursor, & .ProseMirror.resize-cursor th, & .ProseMirror.resize-cursor td':
        {
          cursor: 'col-resize !important' as 'col-resize',
        },
      // Search result highlighting
      '& .search-result': {
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(255, 235, 59, 0.3)' : 'rgba(255, 235, 59, 0.5)',
        borderRadius: '2px',
      },
      '& .search-result-current': {
        backgroundColor:
          theme.palette.mode === 'dark' ? 'rgba(255, 152, 0, 0.5)' : 'rgba(255, 152, 0, 0.7)',
        outline: `2px solid ${theme.palette.primary.main}`,
        outlineOffset: '1px',
      },
      // Task item styling (list-based checkboxes)
      // The checkbox is positioned to the left of content
      // Content aligns with body text (task item pulls back to cancel list indentation)
      '& li[data-type="taskItem"]': {
        display: 'flex',
        alignItems: 'flex-start',
        listStyle: 'none',
        position: 'relative',
        // Pull back to cancel list padding, so content aligns with body text
        // Lists have paddingLeft: 2 (16px), so we offset by -16px
        marginLeft: -2, // MUI spacing: -16px
        // Add padding on left for the checkbox
        paddingLeft: '28px', // 18px checkbox + 10px gap

        // Checkbox wrapper - positioned absolutely in the padding area
        '& .task-checkbox-wrapper': {
          position: 'absolute',
          left: 0,
          top: '2px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          userSelect: 'none',
        },

        // Checkbox element
        '& .task-checkbox': {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '18px',
          height: '18px',
          border: `2px solid ${theme.palette.text.secondary}`,
          borderRadius: '3px',
          fontSize: '0.75rem',
          fontWeight: 700,
          lineHeight: 1,
          transition: 'all 0.15s ease',
        },

        // Task content area
        '& .task-content': {
          flex: 1,
          minWidth: 0,
        },

        // Unchecked state - empty checkbox
        '&[data-checked="unchecked"]': {
          '& .task-checkbox': {
            backgroundColor: 'transparent',
          },
          '& .task-content': {
            textDecoration: 'none',
            opacity: 1,
          },
        },

        // Checked state - green checkbox with checkmark, conditional strikethrough
        '&[data-checked="checked"]': {
          '& .task-checkbox': {
            backgroundColor: theme.palette.success.main,
            borderColor: theme.palette.success.main,
            color: '#ffffff',
          },
          '& .task-content': completedContentStyles,
        },

        // Nope state - red checkbox with X, conditional strikethrough
        '&[data-checked="nope"]': {
          '& .task-checkbox': {
            backgroundColor: theme.palette.error.main,
            borderColor: theme.palette.error.main,
            color: '#ffffff',
          },
          '& .task-content': completedContentStyles,
        },
      },
      // Collapsible heading wrapper styling
      '& .heading-wrapper': {
        position: 'relative',
        // Preserve heading margins from the inner h1/h2/h3
        '& h1, & h2, & h3': {
          margin: 0, // Reset margin since wrapper handles spacing
        },
      },
      // Collapse toggle button - positioned in left margin, vertically centered
      '& .heading-collapse-toggle': {
        position: 'absolute',
        left: '-20px', // Position in the left margin
        top: '50%',
        transform: 'translateY(-50%)',
        width: '20px',
        height: '20px',
        padding: 0,
        border: 'none',
        background: 'transparent',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: '3px',
        color: theme.palette.primary.main,
        fontSize: '1.125rem',
        lineHeight: 1,
        transition: 'background-color 0.15s ease, opacity 0.15s ease',
        opacity: 0.7,
        '&:hover': {
          backgroundColor:
            theme.palette.mode === 'dark' ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)',
          opacity: 1,
        },
      },
      // Collapsed content - hidden via decoration plugin
      '& .collapsed-content': {
        display: 'none',
      },
      // Print styles: show all content regardless of collapse state
      '@media print': {
        '& .collapsed-content': {
          display: 'block',
        },
        '& .heading-collapse-toggle': {
          display: 'none',
        },
      },
    },
  };
}

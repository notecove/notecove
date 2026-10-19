/**
 * TipTap Editor Component
 *
 * Rich text editor using TipTap with Yjs collaboration support.
 * Syncs with main process CRDT via IPC.
 */

import {
  forwardRef,
  useEffect,
  useState,
  useRef,
  useMemo,
  useCallback,
  useImperativeHandle,
} from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import type { EditorProps } from '@tiptap/pm/view';
import {
  Box,
  useTheme,
  Chip,
  Fade,
  CircularProgress,
  Menu,
  MenuItem,
  Divider,
  Typography,
  Popper,
  Paper,
  List,
  ListItemButton,
  ListItemText,
  ClickAwayListener,
} from '@mui/material';
import SyncIcon from '@mui/icons-material/Sync';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Editor requires local Yjs doc
import * as Y from 'yjs';
import { yUndoPluginKey } from '@tiptap/y-tiptap';
// DOMSerializer is used by useEditorContextMenu
import { EditorToolbar } from './EditorToolbar';
import { type MentionNodeAttributes } from './extensions/MentionNode';
import { type PDFNodeAttrs } from './extensions/PDF';
import { type VideoNodeAttrs } from './extensions/Video';
import { DatePickerDialog } from './DatePickerDialog';
import { MentionPopover } from './MentionPopover';
// clearNoteTitleCache and prefetchNoteTitles are used by useNoteSync
import { setWebLinkCallbacks } from './extensions/WebLink';
import {
  scrollToHeadingById,
  extractHeadingsFromDoc,
  type TocHeading,
} from './extensions/headingUtils';
import { getTipTapEditorStyles } from './tipTapEditorStyles';
import { getEditorExtensions, type EditorExtensionCallbacks } from './getEditorExtensions';
import { useNoteSync, type UseNoteSyncRefs, type UseNoteSyncState } from './useNoteSync';
import { useEditorStateRestoration } from './useEditorStateRestoration';
import { useEditorImages } from './useEditorImages';
import { useEditorComments, type CommentCallbacks } from './useEditorComments';
import { useEditorContextMenu } from './useEditorContextMenu';
import { useEditorLinkPopovers } from './useEditorLinkPopovers';
import {
  useChipHoverPreview,
  CHIP_EXPAND_TO_CARD_EVENT,
  CHIP_CONVERT_TO_PLAIN_LINK_EVENT,
  type ChipExpandToCardEventDetail,
  type ChipConvertToPlainLinkEventDetail,
} from './useChipHoverPreview';
import { useScrollToCommentMark } from './useScrollToCommentMark';
import { useTaskLinkPreview } from './useTaskLinkPreview';
import { linkOpenMenuItems, type LinkTarget } from '../LinkContextMenu';
import { taskUnfurlMenuItems } from './taskUnfurlMenuItems';
import { isTaskLinkUnfurled, getUnfurledTaskLinkRanges } from './extensions/TaskLink';
import { detectLinkContext, countLinksInParagraph } from './utils/linkContext';
import { applyLinkToSelectionFromView, isUrl } from './utils/pasteUrlOverSelection';
import { ImageLightbox } from './ImageLightbox';
import { PDFViewerWrapper, openPDFViewer } from './PDFViewerWrapper';
import { useCheckboxSettings } from '../../contexts/CheckboxSettingsContext';
import { useFontSettings } from '../../contexts/FontSettingsContext';
import { usePageWidth } from '../../contexts/PageWidthContext';
import { useSpellcheckSettings } from '../../contexts/SpellcheckSettingsContext';
import { ImageContextMenu } from './ImageContextMenu';
import { PDFContextMenu, openPDFContextMenu } from './PDFContextMenu';
import { FileAttachmentContextMenu, openFileContextMenu } from './FileAttachmentContextMenu';
import { VideoContextMenu, openVideoContextMenu } from './VideoContextMenu';
import { TableSizePickerDialog } from './TableSizePickerDialog';
import { EmojiPicker } from './EmojiPicker';
import { SearchPanel } from './SearchPanel';
// LinkPopover, LinkInputPopover, TextAndUrlInputPopover, detectUrlFromSelection are used by useEditorLinkPopovers
// useWindowState and useNoteScrollPosition are used by useEditorStateRestoration
// sanitizeClipboardHtml is used by editorProps.handlePaste and useEditorContextMenu

// MIME type helpers are in useEditorImages.ts

// Debug flag for selection/blur investigation
const DEBUG_SELECTION = false;

/**
 * DOI pattern: bare DOI (10.XXXX/...) or doi.org URL or doi: prefix.
 * Returns the normalized bare DOI if found in the text, or null.
 */
const DOI_PATTERN = /(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:)?(10\.\d{4,}\/\S+)/i;

function extractDOIFromText(text: string): string | null {
  const match = DOI_PATTERN.exec(text);
  if (!match) return null;
  // Strip trailing punctuation that may have been caught
  const raw = match[1]!.replace(/[.,;:)\]}>'"]+$/, '');
  return raw || null;
}

/**
 * Imperative handle for TipTapEditor — allows parent components to trigger
 * scroll-to-heading actions without prop drilling.
 */
export interface TipTapEditorHandle {
  /**
   * Expand the heading (if collapsed) and scroll to it.
   * No-op if the editor is not ready or the heading ID is not found.
   */
  scrollToAndExpandHeading: (headingId: string) => void;
}

/**
 * User profile for comment authorship
 */
interface UserProfile {
  profileId: string;
  username: string;
  handle: string;
}

interface TipTapEditorProps {
  noteId: string | null;
  readOnly?: boolean;
  isNewlyCreated?: boolean;
  onNoteLoaded?: () => void;
  onTitleChange?: (noteId: string, title: string, contentText: string) => void;
  showSearchPanel?: boolean;
  onSearchPanelClose?: () => void;
  onNavigateToNote?: (noteId: string, headingId?: string) => void;
  /** Lifted search term state for retention across panel open/close */
  searchTerm?: string;
  /** Callback to update the lifted search term state */
  onSearchTermChange?: (term: string) => void;
  /** Currently selected comment thread ID (for highlighting) */
  selectedThreadId?: string | null;
  /** Callback when a comment mark is clicked */
  onCommentClick?: (threadId: string) => void;
  /** Callback when editor body is clicked but not on a comment highlight */
  onEditorBodyClick?: () => void;
  /** Callback to add a comment on the current selection */
  onAddComment?: (selection: { from: number; to: number; text: string; threadId: string }) => void;
  /** Callback when "view comments" button is clicked (opens panel without thread selection) */
  onViewComments?: () => void;
  /** When true, hides comment buttons in the toolbar (used in task editors) */
  hideCommentButtons?: boolean;
  /** Heading ID to scroll to after note loads */
  pendingHeadingId?: string;
  /** Callback when a task link is clicked (to open the task) */
  onTaskClick?: ((taskId: string) => void) | undefined;
  /** Called with the editor instance when the editor is ready (or null when destroyed) */
  onEditorReady?: (editor: Editor | null) => void;
  /** When true, skip reporting this note to the window state manager (used in task editors
   *  where the task is reported separately via reportCurrentTask) */
  skipWindowStateReport?: boolean;
  /** When true, toolbar uses position:sticky so it stays visible when the editor
   *  is embedded inside a scroll container (e.g. task detail panel). */
  stickyToolbar?: boolean;
  /** Called whenever the heading list changes (live, from editor state). Used by OutlineTocPanel. */
  onHeadingsChange?: (headings: TocHeading[]) => void;
  /** Called when a DOI is detected in pasted text (bare or doi.org URL form) */
  onDOIDetected?: (doi: string) => void;
  /** When true, enables the CitekeyDecoration extension (BibTeX entitlement required) */
  showCitekeyDecoration?: boolean;
  /** Whether the editor is being used for a note or a task (affects attachment IPC calls) */
  itemType?: 'note' | 'task';
  /** Callback when the attachments panel button is clicked in the toolbar */
  onAttachmentsPanelClick?: () => void;
}

export const TipTapEditor = forwardRef<TipTapEditorHandle, TipTapEditorProps>(function TipTapEditor(
  {
    noteId,
    readOnly = false,
    isNewlyCreated = false,
    onNoteLoaded,
    onTitleChange,
    showSearchPanel = false,
    onSearchPanelClose,
    onNavigateToNote,
    searchTerm = '',
    onSearchTermChange,
    selectedThreadId,
    onCommentClick,
    onEditorBodyClick,
    onAddComment,
    onViewComments,
    hideCommentButtons = false,
    pendingHeadingId,
    onTaskClick,
    onEditorReady,
    skipWindowStateReport = false,
    stickyToolbar = false,
    onHeadingsChange,
    onDOIDetected,
    showCitekeyDecoration = false,
    itemType = 'note',
    onAttachmentsPanelClick,
  }: TipTapEditorProps,
  ref
) {
  const theme = useTheme();
  const { strikethrough } = useCheckboxSettings();
  const { fontFamilyCss } = useFontSettings();
  const {
    isWide: widePageMode,
    isLoading: widePageLoading,
    toggle: toggleWidePage,
  } = usePageWidth(noteId);
  const { spellcheckEnabled } = useSpellcheckSettings();
  const [yDoc] = useState(() => {
    // CRITICAL: Use noteId as GUID to match main process's Y.Doc
    // This ensures updates from renderer have matching client IDs that main process expects
    const doc = new Y.Doc(noteId ? { guid: noteId } : undefined);
    console.log(
      `[TipTapEditor] Created Y.Doc for note ${noteId}, guid: ${doc.guid}, clientID: ${doc.clientID}`
    );

    // Add debug listener for e2e tests
    doc.on('update', () => {
      console.log(`[TipTapEditor Y.Doc] Update event fired`);
    });

    return doc;
  });
  // Track whether text is selected (for enabling comment button)
  const [hasTextSelection, setHasTextSelection] = useState(false);
  // Current user profile for comment authorship (loaded via effect, passed to useEditorComments)
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const syncIndicatorTimerRef = useRef<NodeJS.Timeout | null>(null);
  // Loading state - start with loading=true to prevent title extraction before note loads
  // Use both state (for rendering) and ref (for callbacks that need synchronous access)
  const [isLoading, setIsLoading] = useState(true);
  const isLoadingRef = useRef(true);
  const noteIdRef = useRef<string | null>(noteId);
  // Track which note has been successfully loaded to skip redundant loads
  const loadedNoteIdRef = useRef<string | null>(null);
  const titleUpdateTimerRef = useRef<NodeJS.Timeout | null>(null);
  const doiCheckTimerRef = useRef<NodeJS.Timeout | null>(null);
  const doiSuppressedUntilRef = useRef<number>(0);
  const updateHandlerRef = useRef<((update: Uint8Array, origin: unknown) => void) | null>(null);
  // Track updates we've sent to main process so we can skip them when they bounce back
  const pendingUpdatesRef = useRef<Set<string>>(new Set());
  // Prevents onUpdate from saving "Untitled" while a remote Y.Doc patch is being applied
  const isApplyingRemoteUpdateRef = useRef(false);
  // Cache the active SD for synchronous access in transformPasted
  const activeSdIdRef = useRef<string | null>(null);
  // Keep the latest onDOIDetected callback in a ref so editorProps (used by
  // useEditor's compareOptions/setOptions equality check) doesn't need to
  // depend on it directly — the parent recreates this callback on every
  // render, which would otherwise make editorProps unstable on every render.
  const onDOIDetectedRef = useRef(onDOIDetected);
  useEffect(() => {
    onDOIDetectedRef.current = onDOIDetected;
  }, [onDOIDetected]);
  // Same pattern for the callbacks captured by extensionCallbacks below —
  // extensionCallbacks feeds into the memoized `extensions` array, which
  // useEditor's compareOptions also checks by reference (element-wise). If
  // onNavigateToNote/onCommentClick were used directly, a parent passing a
  // fresh inline callback on every render would force extensions to be
  // rebuilt with brand-new instances every render, triggering the same
  // spurious setOptions()/Yjs-transaction cascade described above.
  const onNavigateToNoteRef = useRef(onNavigateToNote);
  useEffect(() => {
    onNavigateToNoteRef.current = onNavigateToNote;
  }, [onNavigateToNote]);
  const onCommentClickRef = useRef(onCommentClick);
  useEffect(() => {
    onCommentClickRef.current = onCommentClick;
  }, [onCommentClick]);

  // Note: Link popover states are owned by useEditorLinkPopovers

  // Table size picker state
  const [tableSizePickerAnchor, setTableSizePickerAnchor] = useState<HTMLElement | null>(null);

  // Emoji picker dialog state
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [emojiAutocompleteRange, setEmojiAutocompleteRange] = useState<{
    from: number;
    to: number;
  } | null>(null);

  // Date picker dialog state (for clicking date chips or selecting @date)
  const [datePickerState, setDatePickerState] = useState<{
    open: boolean;
    anchorEl: HTMLElement | null;
    initialDate: string | null;
    from: number;
    to: number;
  }>({
    open: false,
    anchorEl: null,
    initialDate: null,
    from: 0,
    to: 0,
  });

  // Mention popover state (for clicking mention chips)
  const [mentionPopoverState, setMentionPopoverState] = useState<{
    open: boolean;
    anchorEl: HTMLElement | null;
    attrs: MentionNodeAttributes | null;
  }>({
    open: false,
    anchorEl: null,
    attrs: null,
  });

  // Note: contextMenu state is owned by useEditorContextMenu
  // Note: overlapPopover state is owned by useEditorComments
  // Note: handleCmdKRef is owned by useEditorLinkPopovers

  // Ref for the scrollable editor container (for scroll position tracking)
  const editorContainerRef = useRef<HTMLDivElement | null>(null);

  // Note: Window state and scroll position persistence are handled by useEditorStateRestoration

  // Set up WebLink callbacks
  // This must be done before useEditor to ensure callbacks are available
  // Note: setLinkPopoverData and handleCmdKRef are stable references (useState setter and useRef)
  // so they don't need to be in the dependency array
  useEffect(() => {
    setWebLinkCallbacks({
      onSingleClick: (href: string, element: HTMLElement, from: number, to: number) => {
        console.log(
          '[WebLink] Single-click callback, showing popover for:',
          href,
          'at',
          from,
          '-',
          to
        );
        setLinkPopoverData({ href, element, from, to });
      },
      onCmdK: () => {
        console.log('[WebLink] Cmd+K pressed');
        // Find the ProseMirror element to anchor the popover
        const proseMirrorEl = document.querySelector<HTMLElement>('.ProseMirror');
        if (!proseMirrorEl) return;

        // Call the handler if it's set
        if (handleCmdKRef.current) {
          handleCmdKRef.current(proseMirrorEl);
        }
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stable refs don't need deps
  }, []);

  // Fetch current user profile on mount for comment authorship and subscribe to changes
  useEffect(() => {
    window.electronAPI.user
      .getCurrentProfile()
      .then((profile) => {
        setUserProfile(profile);
      })
      .catch((err) => {
        console.error('[TipTapEditor] Failed to get user profile:', err);
        // Use fallback values if profile fetch fails
        setUserProfile({
          profileId: 'unknown',
          username: 'Anonymous',
          handle: '@anonymous',
        });
      });

    // Subscribe to profile changes (when user updates settings)
    const unsubscribe = window.electronAPI.user.onProfileChanged((profile) => {
      console.log('[TipTapEditor] User profile changed:', profile);
      setUserProfile(profile);
    });

    return unsubscribe;
  }, []);

  // Listen for date picker requests from AtMention extension (@date keyword)
  useEffect(() => {
    const handleShowDatePicker = (event: CustomEvent<{ from: number; to: number }>) => {
      const { from, to } = event.detail;
      console.log('[TipTapEditor] Date picker requested at', from, '-', to);

      // Find the ProseMirror element to anchor the popover
      const proseMirrorEl = document.querySelector<HTMLElement>('.ProseMirror');
      if (!proseMirrorEl) return;

      setDatePickerState({
        open: true,
        anchorEl: proseMirrorEl,
        initialDate: null, // No initial date for new date picker
        from,
        to,
      });
    };

    window.addEventListener('notecove:showDatePicker', handleShowDatePicker as EventListener);
    return () => {
      window.removeEventListener('notecove:showDatePicker', handleShowDatePicker as EventListener);
    };
  }, []);

  // Memoize extension callbacks to prevent recreation on every render
  const extensionCallbacks = useMemo<EditorExtensionCallbacks>(
    () => ({
      onMentionClick: (attrs: MentionNodeAttributes, element: HTMLElement) => {
        console.log('[MentionNode] Clicked mention:', attrs);
        setMentionPopoverState({
          open: true,
          anchorEl: element,
          attrs,
        });
      },
      onDateClick: (date: string, from: number, to: number) => {
        console.log('[DateChip] Clicked date:', date, 'at', from, '-', to);
        // Find the date chip element that was clicked
        const dateChipEl = document.querySelector<HTMLElement>(
          `.date-chip[data-date="${date}"][data-from="${from}"]`
        );
        if (dateChipEl) {
          setDatePickerState({
            open: true,
            anchorEl: dateChipEl,
            initialDate: date,
            from,
            to,
          });
        }
      },
      onLinkClick: (linkNoteId: string, headingId?: string) => {
        // Single click: Navigate to note in same window
        console.log('[InterNoteLink] Single click on note:', linkNoteId, 'heading:', headingId);
        if (onNavigateToNoteRef.current) {
          onNavigateToNoteRef.current(linkNoteId, headingId);
        }
      },
      onLinkDoubleClick: (linkNoteId: string, headingId?: string) => {
        // Double click: Open note in new window (minimal layout)
        console.log('[InterNoteLink] Double click on note:', linkNoteId, 'heading:', headingId);
        void window.electronAPI.testing
          .createWindow({
            noteId: linkNoteId,
            ...(headingId && { headingId }),
            minimal: true,
          })
          .then(() => {
            console.log('[InterNoteLink] New window created for note:', linkNoteId);
          })
          .catch((err) => {
            console.error('[InterNoteLink] Failed to create new window:', err);
          });
      },
      onCommentClick: (threadId: string) => {
        onCommentClickRef.current?.(threadId);
      },
      getCurrentNoteId: () => noteIdRef.current,
      onEmojiPickerOpen: (range?: { from: number; to: number }) => {
        console.log('[Emoji] Opening emoji picker from autocomplete', range);
        setEmojiPickerOpen(true);
        // Save the autocomplete range so we can delete it when an emoji is selected
        if (range) {
          setEmojiAutocompleteRange(range);
        }
      },
      onPDFOpen: (attachmentId: string, sdId: string) => {
        console.log('[PDF] Opening PDF viewer:', { attachmentId, sdId, noteId });
        if (!noteId) {
          console.error('[PDF] Cannot open PDF: no active note');
          return;
        }
        openPDFViewer({
          attachmentId,
          sdId,
          itemType,
          itemId: noteId,
        });
      },
      onPDFContextMenu: (
        mouseX: number,
        mouseY: number,
        attrs: PDFNodeAttrs,
        onUpdateAttrs: (attrs: Partial<PDFNodeAttrs>) => void,
        onDelete: () => void
      ) => {
        if (!noteId) {
          console.error('[PDF] Cannot open context menu: no active note');
          return;
        }
        openPDFContextMenu({
          mouseX,
          mouseY,
          attrs,
          itemType,
          itemId: noteId,
          onUpdateAttrs,
          onDelete,
        });
      },
      onFileContextMenu: (mouseX, mouseY, attrs, onUpdateAttrs, onDelete) => {
        if (!noteId) {
          console.error('[File] Cannot open context menu: no active note');
          return;
        }
        openFileContextMenu({
          mouseX,
          mouseY,
          attrs,
          itemType,
          itemId: noteId,
          onUpdateAttrs,
          onDelete,
        });
      },
      onVideoContextMenu: (
        mouseX: number,
        mouseY: number,
        attrs: VideoNodeAttrs,
        onUpdateAttrs: (attrs: Partial<VideoNodeAttrs>) => void,
        onDelete: () => void
      ) => {
        if (!noteId) {
          console.error('[Video] Cannot open context menu: no active note');
          return;
        }
        openVideoContextMenu({
          mouseX,
          mouseY,
          attrs,
          itemType,
          itemId: noteId,
          onUpdateAttrs,
          onDelete,
        });
      },
      getItemType: () => itemType,
      getItemId: () => noteIdRef.current,
    }),
    // onNavigateToNote/onCommentClick intentionally excluded — read via refs
    // above so this object (and the `extensions` array derived from it) stays
    // referentially stable across renders where only those callbacks changed.
    [noteId, itemType]
  );

  // Get configured extensions using the callbacks
  const extensions = useMemo(
    () => getEditorExtensions(yDoc, extensionCallbacks, { showCitekeyDecoration }),
    [yDoc, extensionCallbacks, showCitekeyDecoration]
  );

  // Stabilize editorProps across renders. useEditor's on-render effect calls
  // setOptions()/view.setProps() whenever this object's reference changes, which
  // cascades into the y-tiptap sync plugin re-pushing the ProseMirror doc into Yjs
  // and firing a spurious tracked transaction — wiping the redo stack right after
  // an undo. Keeping this reference stable unless its real inputs change avoids that.
  const editorProps = useMemo<EditorProps>(
    () => ({
      attributes: {
        class: 'prose prose-sm sm:prose lg:prose-lg xl:prose-2xl mx-auto focus:outline-none',
        spellcheck: spellcheckEnabled ? 'true' : 'false',
      },
      // Handle paste from clipboard (markdown tables and images)
      handlePaste: (view, event, _slice) => {
        const clipboardData = event.clipboardData;
        if (!clipboardData) return false;

        const pastedText = clipboardData.getData('text/plain');

        // When text is selected and a URL is pasted, turn the selected text
        // into a link instead of replacing it with a chip/unfurl
        if (!view.state.selection.empty) {
          if (pastedText && applyLinkToSelectionFromView(view, pastedText)) {
            event.preventDefault();
            return true;
          }
        }

        // When nothing is selected and an app-scheme URL is pasted (e.g. shortcuts://),
        // insert it as linked text. TipTap's built-in linkOnPaste only handles http/https
        // via linkifyjs, so non-web schemes need explicit handling here.
        if (view.state.selection.empty && pastedText && isUrl(pastedText.trim())) {
          const url = pastedText.trim();
          // Only intercept for non-http/https schemes — http/https are handled by linkOnPaste
          if (!url.startsWith('http://') && !url.startsWith('https://')) {
            const { state, dispatch } = view;
            const { from } = state.selection;
            const linkMarkType = state.schema.marks['link'];
            if (linkMarkType) {
              const mark = linkMarkType.create({ href: url });
              const textNode = state.schema.text(url, [mark]);
              const tr = state.tr.insert(from, textNode);
              dispatch(tr);
              event.preventDefault();
              return true;
            }
          }
        }

        // Detect DOIs in pasted plain text (bare or doi.org URL form)
        if (onDOIDetectedRef.current) {
          const pastedText = clipboardData.getData('text/plain').trim();
          const doi = extractDOIFromText(pastedText);
          if (doi) {
            onDOIDetectedRef.current(doi);
          }
        }

        // TODO: Add markdown table paste handling in Phase 7 (Copy/Paste)
        // For now, markdown tables can be created via the toolbar button

        const items = clipboardData.items;

        // Look for image data in clipboard
        for (const item of items) {
          if (item.type.startsWith('image/')) {
            // IMPORTANT: Capture MIME type synchronously before any async operations.
            // The clipboard DataTransferItem becomes invalid after the event handler returns,
            // so item.type would be empty if read inside an async callback.
            const mimeType = item.type;
            console.log('[TipTapEditor] Image paste detected, type:', mimeType);

            // Get the image as a blob
            const blob = item.getAsFile();
            if (!blob) {
              console.log('[TipTapEditor] Could not get blob from clipboard item');
              continue;
            }

            // Read as ArrayBuffer and save via IPC
            blob
              .arrayBuffer()
              .then(async (buffer) => {
                // Get the active SD to save the image in
                const sdId = await window.electronAPI.sd.getActive();
                if (!sdId) {
                  console.error('[TipTapEditor] No active SD, cannot save image');
                  return;
                }

                const data = new Uint8Array(buffer);

                console.log('[TipTapEditor] Saving image, size:', data.length, 'type:', mimeType);

                // Save the image via IPC (returns {imageId, filename})
                const result = await window.electronAPI.image.save(sdId, data, mimeType);
                console.log('[TipTapEditor] Image saved with ID:', result.imageId);

                // Insert the image node at current cursor position
                const { state } = view;
                const imageNode = state.schema.nodes['notecoveImage'];
                if (imageNode) {
                  const node = imageNode.create({
                    imageId: result.imageId,
                    sdId,
                  });
                  const tr = state.tr.replaceSelectionWith(node);
                  view.dispatch(tr);
                  console.log('[TipTapEditor] Image node inserted');
                }
              })
              .catch((err) => {
                console.error('[TipTapEditor] Failed to save pasted image:', err);
              });

            // Prevent default paste handling for this image
            event.preventDefault();
            return true;
          }
        }

        // Let other handlers process non-image paste
        return false;
      },
      // Note: Image drop is handled by a DOM-level event listener in a useEffect
      // below. ProseMirror's handleDrop prop doesn't get triggered by synthetic
      // events (from tests), so we use the DOM listener which works for both.

      // Custom clipboard text serializer to fix newline handling when copying
      // Default TipTap behavior adds too many newlines within lists.
      // We want:
      // - Paragraphs separated by blank lines (double newline) to preserve that spacing
      // - List items separated by single newlines (not double)
      // - List markers (-, 1., [ ], etc.) preserved
      clipboardTextSerializer: (slice) => {
        const results: string[] = [];

        // Helper to get text content from a node
        const getTextContent = (node: typeof slice.content.firstChild): string => {
          if (!node) return '';
          if (node.isText) return node.text ?? '';

          let text = '';
          node.forEach((child) => {
            text += getTextContent(child);
          });
          return text;
        };

        // Helper to process list items - returns array of item texts with markers
        const processListItems = (
          listNode: typeof slice.content.firstChild,
          listType: string
        ): string[] => {
          const items: string[] = [];
          let index = 1;
          listNode?.forEach((item) => {
            const text = getTextContent(item).trim();
            if (text) {
              // Add appropriate marker based on list type and item state
              if (listType === 'orderedList') {
                items.push(`${index}. ${text}`);
                index++;
              } else if (listType === 'taskList' || item.type.name === 'taskItem') {
                // Check task item state
                const checked = item.attrs['checked'] as string | undefined;
                const marker = checked === 'checked' ? '[x]' : checked === 'nope' ? '[-]' : '[ ]';
                items.push(`${marker} ${text}`);
              } else {
                // bulletList
                items.push(`- ${text}`);
              }
            }
          });
          return items;
        };

        // Collect consecutive list items together so they can be joined with single newlines
        let pendingListItems: string[] = [];

        const flushListItems = () => {
          if (pendingListItems.length > 0) {
            results.push(pendingListItems.join('\n'));
            pendingListItems = [];
          }
        };

        // Process each top-level node
        slice.content.forEach((node) => {
          const nodeType = node.type.name;

          // Handle lists specially - join items with single newlines
          if (nodeType === 'bulletList' || nodeType === 'orderedList' || nodeType === 'taskList') {
            flushListItems(); // Flush any pending individual items first
            const items = processListItems(node, nodeType);
            if (items.length > 0) {
              results.push(items.join('\n'));
            }
          } else if (nodeType === 'listItem') {
            // Collect individual listItem nodes (when copying just a list without wrapper)
            const text = getTextContent(node).trim();
            if (text) {
              pendingListItems.push(`- ${text}`);
            }
          } else if (nodeType === 'taskItem') {
            // Collect individual taskItem nodes
            const text = getTextContent(node).trim();
            if (text) {
              const checked = node.attrs['checked'] as string | undefined;
              const marker = checked === 'checked' ? '[x]' : checked === 'nope' ? '[-]' : '[ ]';
              pendingListItems.push(`${marker} ${text}`);
            }
          } else if (nodeType === 'oembedUnfurl') {
            flushListItems();
            // For oEmbed unfurl blocks, return the URL (title is in the HTML format)
            const url = node.attrs['url'] as string | undefined;
            if (url) {
              results.push(url);
            }
          } else {
            flushListItems();
            // For paragraphs, headings, etc - get text content
            const text = getTextContent(node).trim();
            if (text) {
              results.push(text);
            }
          }
        });

        // Flush any remaining list items
        flushListItems();

        // Join top-level blocks with double newlines to preserve paragraph spacing
        return results.join('\n\n');
      },
      // Transform pasted content to handle cross-SD image copying
      // When content with images is pasted from another SD, copy the image files
      // and update the sdId attribute to point to the current SD.
      transformPasted: (slice) => {
        const targetSdId = activeSdIdRef.current;

        // If we don't have a cached target SD, just return the slice unchanged
        // The image will try to load from its original SD (may still work)
        if (!targetSdId) {
          return slice;
        }

        // Helper to recursively transform image nodes to update sdId
        // Also triggers background copy operations for cross-SD images
        const transformNode = (
          node: typeof slice.content.firstChild
        ): typeof slice.content.firstChild => {
          if (!node) return node;

          if (node.type.name === 'notecoveImage') {
            const sourceSdId = node.attrs['sdId'] as string | undefined;
            const imageId = node.attrs['imageId'] as string | undefined;

            if (sourceSdId && imageId && sourceSdId !== targetSdId) {
              // Trigger async copy in background
              console.log(
                `[TipTapEditor] Cross-SD paste: copying image ${imageId} from ${sourceSdId} to ${targetSdId}`
              );
              window.electronAPI.image
                .copyToSD(sourceSdId, targetSdId, imageId)
                .then((result) => {
                  if (result.success) {
                    console.log(
                      `[TipTapEditor] Image ${imageId} copied successfully`,
                      result.alreadyExists ? '(already existed)' : ''
                    );
                  } else {
                    console.error(`[TipTapEditor] Failed to copy image ${imageId}:`, result.error);
                  }
                })
                .catch((err) => {
                  console.error(`[TipTapEditor] Error copying image ${imageId}:`, err);
                });

              // Create new node with updated sdId
              return node.type.create(
                { ...node.attrs, sdId: targetSdId },
                node.content,
                node.marks
              );
            }
          }

          // For other nodes, recursively transform children
          if (node.content.size > 0) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const newContent: any[] = [];
            let hasChanges = false;
            node.content.forEach((child) => {
              const newChild = transformNode(child);
              if (newChild !== child) {
                hasChanges = true;
              }
              newContent.push(newChild);
            });

            // Only create new node if children changed

            if (hasChanges) {
              // Use ProseMirror's Fragment.from to create a new fragment
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const Fragment = node.content.constructor as any;

              const newFragment = Fragment.fromArray(newContent) as typeof node.content;
              return node.copy(newFragment);
            }
          }
          return node;
        };

        // Transform the slice
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const newContent: any[] = [];
        let hasChanges = false;
        slice.content.forEach((node) => {
          const newNode = transformNode(node);
          if (newNode !== node) {
            hasChanges = true;
          }
          newContent.push(newNode);
        });

        // Return transformed slice if there were changes

        if (hasChanges) {
          // Use ProseMirror's Fragment.from to create a new fragment
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const Fragment = slice.content.constructor as any;

          const newFragment = Fragment.fromArray(newContent) as typeof slice.content;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          return new (slice.constructor as any)(newFragment, slice.openStart, slice.openEnd);
        }

        return slice;
      },
      // Handle DOM events for debugging selection/blur behavior
      handleDOMEvents: {
        blur: (view) => {
          if (DEBUG_SELECTION) {
            const { from, to, empty } = view.state.selection;
            console.log(
              '[TipTapEditor] Editor blur event. Selection:',
              `from=${from}, to=${to}, empty=${empty}`
            );
          }
          return false; // Let other handlers process
        },
        focus: (view) => {
          if (DEBUG_SELECTION) {
            const { from, to, empty } = view.state.selection;
            console.log(
              '[TipTapEditor] Editor focus event. Selection:',
              `from=${from}, to=${to}, empty=${empty}`
            );
          }
          return false; // Let other handlers process
        },
        mouseup: (view, event) => {
          if (DEBUG_SELECTION) {
            const { from, to, empty } = view.state.selection;
            const target = event.target as HTMLElement;
            const isOutsideEditor = !view.dom.contains(target);
            console.log(
              '[TipTapEditor] mouseup event. Outside editor:',
              isOutsideEditor,
              'Selection:',
              `from=${from}, to=${to}, empty=${empty}`
            );
          }
          return false; // Let other handlers process
        },
      },
    }),
    // onDOIDetected is intentionally excluded — it's read via onDOIDetectedRef
    // so this object's reference stays stable even when the parent passes a
    // new callback instance on every render (see onDOIDetectedRef above).
    [spellcheckEnabled]
  );

  // Track content changes for title extraction and heading updates.
  // Stabilized via useCallback so useEditor's on-render effect doesn't see a
  // changed `onUpdate` reference on every render (see editorProps comment above).
  const handleEditorUpdate = useCallback(
    ({ editor }: { editor: Editor }) => {
      // Don't extract while loading a note or applying a remote Y.Doc patch —
      // the editor state may be transiently empty during patch application,
      // which would produce a spurious "Untitled" title save.
      if (isLoadingRef.current || isApplyingRemoteUpdateRef.current) {
        console.log('[TipTapEditor] onUpdate fired but loading/remote flag is set, skipping');
        return;
      }

      // Don't extract if no note is selected
      if (!noteIdRef.current) {
        console.log('[TipTapEditor] onUpdate fired but no noteId, skipping');
        return;
      }

      // Update outline TOC headings on every content change
      if (onHeadingsChange) {
        onHeadingsChange(extractHeadingsFromDoc(editor.getJSON()));
      }

      // Don't extract title if editor is read-only (e.g., for deleted notes)
      if (readOnly) {
        return;
      }

      // Extract title from first line and debounce the update
      const firstLine = editor.state.doc.firstChild;
      if (firstLine && onTitleChange) {
        const titleText = firstLine.textContent.trim();
        console.log(
          `[TipTapEditor] onUpdate extracting title for note ${noteIdRef.current}: "${titleText}"`
        );

        // Clear existing timer
        if (titleUpdateTimerRef.current) {
          clearTimeout(titleUpdateTimerRef.current);
        }

        // Capture the noteId NOW, before debounce delay
        const capturedNoteId = noteIdRef.current;

        // Debounce title update by 300ms for snappy updates
        titleUpdateTimerRef.current = setTimeout(() => {
          // Extract full text content for FTS5 indexing
          // Manually extract with block separators to preserve word boundaries
          let text = '';
          editor.state.doc.descendants((node) => {
            if (node.isText) {
              text += node.text ?? '';
            } else if (node.isBlock && text.length > 0 && !text.endsWith('\n')) {
              // Add newline between blocks for proper snippet generation
              text += '\n';
            }
            return true;
          });

          console.log(
            `[TipTapEditor] Sending title update for note ${capturedNoteId}: "${titleText || 'Untitled'}"`
          );

          onTitleChange?.(capturedNoteId, titleText || 'Untitled', text.trim());
        }, 300);
      }

      // Detect DOIs typed into the editor (debounced 1 s after last keystroke).
      // Scans the paragraph containing the cursor — avoids rescanning the whole doc
      // on every keystroke while still catching DOIs typed anywhere in a block.
      if (onDOIDetected) {
        if (Date.now() < doiSuppressedUntilRef.current) return;
        if (doiCheckTimerRef.current) clearTimeout(doiCheckTimerRef.current);
        doiCheckTimerRef.current = setTimeout(() => {
          const { $from } = editor.state.selection;
          const blockText = $from.parent.textContent;
          const doi = extractDOIFromText(blockText);
          if (doi) onDOIDetected(doi);
        }, 1000);
      }
    },
    [onHeadingsChange, readOnly, onTitleChange, onDOIDetected]
  );

  // Track selection changes for enabling comment button.
  // Stabilized via useCallback for the same reason as handleEditorUpdate above.
  const handleEditorSelectionUpdate = useCallback(({ editor }: { editor: Editor }) => {
    const { from, to, empty } = editor.state.selection;
    if (DEBUG_SELECTION) {
      console.log(
        '[TipTapEditor] onSelectionUpdate. Selection:',
        `from=${from}, to=${to}, empty=${empty}`
      );
    }
    setHasTextSelection(!empty);
  }, []);

  const editor = useEditor({
    extensions,
    // Don't set initial content - let Yjs/Collaboration handle it from loaded state
    // Setting content here causes onUpdate to fire before note loads
    // Disable editing while loading or if readOnly
    editable: !readOnly && !isLoading,
    // TipTap 3: EditorToolbar uses useEditorState hook for efficient selective re-rendering
    // No need for shouldRerenderOnTransaction since toolbar state is tracked via useEditorState
    editorProps,
    // Track content changes for title extraction and heading updates
    onUpdate: handleEditorUpdate,
    // Track selection changes for enabling comment button
    onSelectionUpdate: handleEditorSelectionUpdate,
  });

  // Create refs and state objects for useNoteSync
  const noteSyncRefs: UseNoteSyncRefs = useMemo(
    () => ({
      isLoadingRef,
      loadedNoteIdRef,
      updateHandlerRef,
      pendingUpdatesRef,
      syncIndicatorTimerRef,
      isApplyingRemoteUpdateRef,
    }),
    [] // Refs are stable, so empty deps is fine
  );

  const noteSyncState: UseNoteSyncState = useMemo(() => ({ setIsLoading }), []);

  // Stable callback for heading extraction — called on update, after load, and after remote updates
  const extractAndReportHeadings = useCallback(() => {
    if (!editor || editor.isDestroyed || !onHeadingsChange) return;
    onHeadingsChange(extractHeadingsFromDoc(editor.getJSON()));
  }, [editor, onHeadingsChange]);

  // Use the note sync hook for loading, updating, and syncing notes
  const noteSyncOptions = useMemo(
    () => ({
      isNewlyCreated,
      readOnly,
      ...(onNoteLoaded && { onNoteLoaded }),
      // Remote updates (CLI, other window, sync) skip onUpdate, so refresh the outline here
      onRemoteUpdateApplied: extractAndReportHeadings,
    }),
    [isNewlyCreated, readOnly, onNoteLoaded, extractAndReportHeadings]
  );
  const { showSyncIndicator } = useNoteSync(
    noteId,
    editor,
    yDoc,
    noteSyncRefs,
    noteSyncState,
    noteSyncOptions
  );

  // Expose imperative handle for scroll-to-heading (used by OutlineTocPanel via EditorPanel)
  useImperativeHandle(
    ref,
    () => ({
      scrollToAndExpandHeading: (headingId: string) => {
        if (!editor || editor.isDestroyed) return;
        editor.commands.expandHeadingById(headingId);
        if (editorContainerRef.current) {
          scrollToHeadingById(editorContainerRef.current, headingId);
        }
      },
    }),
    [editor]
  );

  // Sync readOnly prop to editor's editable state (handles async metadata updates)
  useEffect(() => {
    if (editor && !editor.isDestroyed) {
      editor.setEditable(!readOnly && !isLoading);
    }
  }, [editor, readOnly, isLoading]);

  // Handle scroll/cursor state restoration and persistence
  useEditorStateRestoration(
    noteId,
    editor,
    isLoading,
    editorContainerRef,
    pendingHeadingId,
    skipWindowStateReport
  );

  // Scroll to heading when pendingHeadingId is set and note has finished loading
  useEffect(() => {
    if (!pendingHeadingId || isLoading || !editor || !editorContainerRef.current) {
      return;
    }

    // Small delay to ensure the editor content is fully rendered
    const scrollTimer = setTimeout(() => {
      const container = editorContainerRef.current;
      if (!container) return;

      const found = scrollToHeadingById(container, pendingHeadingId);
      if (found) {
        console.log('[TipTapEditor] Scrolled to heading:', pendingHeadingId);
      } else {
        console.warn('[TipTapEditor] Heading not found:', pendingHeadingId);
      }
    }, 100);

    return () => {
      clearTimeout(scrollTimer);
    };
  }, [pendingHeadingId, isLoading, editor]);

  // Extract headings after note finishes loading (initial TOC population)
  useEffect(() => {
    if (!isLoading && editor && !editor.isDestroyed) {
      extractAndReportHeadings();
    }
  }, [isLoading, editor, extractAndReportHeadings]);

  // Handle image drag-and-drop and keyboard shortcuts
  // Pass noteId for ordinal-based media storage (Phase 12)
  useEditorImages(editor, editorContainerRef, noteId);

  // Scroll editor to comment mark and highlight it when a thread is selected
  useScrollToCommentMark(selectedThreadId, editorContainerRef);

  // Handle comment interactions
  const commentCallbacks: CommentCallbacks = useMemo(
    () => ({
      ...(onCommentClick && { onCommentClick }),
      ...(onEditorBodyClick && { onEditorBodyClick }),
      ...(onAddComment && { onAddComment }),
    }),
    [onCommentClick, onEditorBodyClick, onAddComment]
  );
  const { openCommentCount, overlapPopover, closeOverlapPopover, handleCommentButtonClick } =
    useEditorComments(noteId, editor, yDoc, userProfile, commentCallbacks);

  // Handle context menu (right-click)
  const {
    contextMenu,
    spellSuggestions,
    handleContextMenu,
    handleClose: handleContextMenuClose,
    handleCut: handleContextMenuCut,
    handleCopy: handleContextMenuCopy,
    handlePaste: handleContextMenuPaste,
    handlePasteAsPlainText: handleContextMenuPasteAsPlainText,
    handleSuggestionAccept: handleContextMenuSuggestionAccept,
    handleAddToDictionary: handleContextMenuAddToDictionary,
    handleIgnoreWord: handleContextMenuIgnoreWord,
  } = useEditorContextMenu(editor);

  // Handle link popovers (view, create, edit links)
  const { setLinkPopoverData, handleCmdKRef, handleLinkButtonClick } =
    useEditorLinkPopovers(editor);

  // Handle chip hover previews (show preview card on hover)
  useChipHoverPreview();

  // Handle task link previews (show preview card on click)
  useTaskLinkPreview({ onOpenTask: onTaskClick });

  // "Open" for a right-clicked link; undefined (item hidden) when the parent has no handler
  const getLinkOpenHandler = (target: LinkTarget): ((target: LinkTarget) => void) | undefined => {
    if (target.kind === 'task') {
      return onTaskClick ? (t) => onTaskClick(t.id) : undefined;
    }
    return onNavigateToNote ? (t) => onNavigateToNote(t.id, t.headingId) : undefined;
  };

  // Keep spellcheck attribute in sync with setting (initial set is via editorProps.attributes)
  useEffect(() => {
    if (!editor) return;
    try {
      editor.view.dom.setAttribute('spellcheck', spellcheckEnabled ? 'true' : 'false');
    } catch {
      // editor.view may not be mounted
    }
  }, [editor, spellcheckEnabled]);

  // Handle expand chip to unfurl card event
  useEffect(() => {
    const handleExpandToCard = (event: Event): void => {
      if (!editor) return;

      const customEvent = event as CustomEvent<ChipExpandToCardEventDetail>;
      const { url, linkFrom, linkTo } = customEvent.detail;

      // Verify the link still exists at this position
      const node = editor.state.doc.nodeAt(linkFrom);
      if (!node?.isText) return;

      const linkMark = node.marks.find((m) => m.type.name === 'link');
      if (linkMark?.attrs['href'] !== url) return;

      // Check context - only expand if in paragraph with single link
      const context = detectLinkContext(editor.state, linkFrom);
      if (context !== 'paragraph') return;

      const linkCount = countLinksInParagraph(editor.state, linkFrom);
      if (linkCount !== 1) return;

      // Get paragraph end
      const $pos = editor.state.doc.resolve(linkFrom);
      const paragraphEnd = $pos.end($pos.depth);

      // Create transaction to insert unfurl block
      let tr = editor.state.tr;

      // Insert unfurl block after paragraph
      const unfurlType = editor.state.schema.nodes['oembedUnfurl'];
      if (unfurlType) {
        const unfurlNode = unfurlType.create({
          url,
          isLoading: true,
        });
        tr = tr.insert(paragraphEnd + 1, unfurlNode);
      }

      // Update ONLY this specific link's displayMode to 'unfurl'
      const newMark = linkMark.type.create({
        ...linkMark.attrs,
        displayMode: 'unfurl',
      });
      tr = tr.removeMark(linkFrom, linkTo, linkMark.type);
      tr = tr.addMark(linkFrom, linkTo, newMark);

      editor.view.dispatch(tr);
    };

    document.addEventListener(CHIP_EXPAND_TO_CARD_EVENT, handleExpandToCard);
    return () => {
      document.removeEventListener(CHIP_EXPAND_TO_CARD_EVENT, handleExpandToCard);
    };
  }, [editor]);

  // Handle chip convert to plain link event
  useEffect(() => {
    if (!editor) return;

    const handleConvertToPlainLink = (e: Event): void => {
      const event = e as CustomEvent<ChipConvertToPlainLinkEventDetail>;
      const { url, linkFrom, linkTo } = event.detail;

      // Verify the link still exists at this position
      const node = editor.state.doc.nodeAt(linkFrom);
      if (!node?.isText) return;

      const linkMark = node.marks.find((m) => m.type.name === 'link');
      if (linkMark?.attrs['href'] !== url) return;

      // Update ONLY this specific link's displayMode to 'link'
      let tr = editor.state.tr;
      const newMark = linkMark.type.create({
        ...linkMark.attrs,
        displayMode: 'link',
      });
      tr = tr.removeMark(linkFrom, linkTo, linkMark.type);
      tr = tr.addMark(linkFrom, linkTo, newMark);

      editor.view.dispatch(tr);
    };

    document.addEventListener(CHIP_CONVERT_TO_PLAIN_LINK_EVENT, handleConvertToPlainLink);
    return () => {
      document.removeEventListener(CHIP_CONVERT_TO_PLAIN_LINK_EVENT, handleConvertToPlainLink);
    };
  }, [editor]);

  // Fix: Ensure UndoManager is properly configured after React StrictMode double-mount
  // React StrictMode unmounts and remounts components, which can break the TipTap
  // Collaboration extension's UndoManager in two ways:
  // 1. The UndoManager may lose itself from trackedOrigins
  // 2. The UndoManager's afterTransactionHandler may be unregistered from the Y.Doc
  useEffect(() => {
    if (editor) {
      const undoPluginState = yUndoPluginKey.getState(editor.state);
      if (undoPluginState?.undoManager) {
        const um = undoPluginState.undoManager;

        // Fix 1: If the UndoManager doesn't have itself in trackedOrigins, add it
        if (!um.trackedOrigins.has(um)) {
          um.trackedOrigins.add(um);
        }

        // Fix 2: If the UndoManager's handler is not registered on Y.Doc, re-register it
        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unnecessary-type-assertion
        const umAny = um as any;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const yDocAny = yDoc as any;

        const observers = yDocAny._observers?.get('afterTransaction');

        const hasUmHandler = observers?.has(umAny.afterTransactionHandler) ?? false;

        if (!hasUmHandler && umAny.afterTransactionHandler) {
          yDoc.on('afterTransaction', umAny.afterTransactionHandler);
        }
      }
    }
  }, [editor, yDoc]);

  // Note: Paste detection for URL linkification of selected text is implemented
  // but currently disabled due to testing limitations with Playwright/Electron.
  // The keydown handler approach (catching Cmd+V) was attempted but couldn't be
  // properly tested because Playwright's keyboard simulation bypasses DOM events
  // when Electron's menu accelerators handle the shortcut.
  // TODO: Re-enable paste detection when a testable solution is found.

  // Cache the active SD when the note changes
  // This enables synchronous access in transformPasted for cross-SD image copying
  useEffect(() => {
    if (noteId) {
      window.electronAPI.sd
        .getActive()
        .then((sdId) => {
          activeSdIdRef.current = sdId;
        })
        .catch(() => {
          activeSdIdRef.current = null;
        });
    } else {
      activeSdIdRef.current = null;
    }
  }, [noteId]);

  // Suppress DOI detection for 2 seconds after a note loads to avoid false positives
  // from Y.Doc sync applying existing content to the editor
  useEffect(() => {
    doiSuppressedUntilRef.current = Date.now() + 2000;
    if (doiCheckTimerRef.current) {
      clearTimeout(doiCheckTimerRef.current);
      doiCheckTimerRef.current = null;
    }
  }, [noteId]);

  // Keep noteIdRef in sync with noteId prop and handle note deselection
  useEffect(() => {
    const previousNoteId = noteIdRef.current;

    if (previousNoteId !== noteId) {
      // If we're deselecting a note (changing from a valid ID to null or different ID),
      // immediately save the current editor content

      if (previousNoteId && editor && onTitleChange) {
        // Don't save if the note is still loading
        if (isLoadingRef.current) {
          console.log(
            `[TipTapEditor] Skipping save during deselection - note ${previousNoteId} still loading`
          );
          noteIdRef.current = noteId;
          return;
        }

        // Clear any pending debounced update
        if (titleUpdateTimerRef.current) {
          clearTimeout(titleUpdateTimerRef.current);
          titleUpdateTimerRef.current = null;
        }
        if (doiCheckTimerRef.current) {
          clearTimeout(doiCheckTimerRef.current);
          doiCheckTimerRef.current = null;
        }

        // Extract and save title immediately
        const firstLine = editor.state.doc.firstChild;
        if (firstLine) {
          const titleText = firstLine.textContent.trim();
          let text = '';
          editor.state.doc.descendants((node) => {
            if (node.isText) {
              text += node.text ?? '';
            } else if (node.isBlock && text.length > 0 && !text.endsWith('\n')) {
              text += '\n';
            }
            return true;
          });
          onTitleChange(previousNoteId, titleText || 'Untitled', text.trim());
        }
      }

      noteIdRef.current = noteId;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]); // editor and onTitleChange intentionally excluded to avoid re-running on every editor update

  // Notify parent when editor instance is ready or destroyed
  useEffect(() => {
    if (onEditorReady) {
      onEditorReady(editor);
    }
    return () => {
      if (onEditorReady) {
        onEditorReady(null);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]); // onEditorReady intentionally excluded to avoid re-running on parent re-renders

  // Cleanup on unmount - save any pending changes before destroying editor
  useEffect(() => {
    return () => {
      // Save current editor content before unmounting
      // IMPORTANT: Only save if note was fully loaded to prevent data corruption

      if (noteId && editor && onTitleChange && !isLoadingRef.current) {
        const firstLine = editor.state.doc.firstChild;
        if (firstLine) {
          const titleText = firstLine.textContent.trim();
          // Skip save when editor is in empty/transitional state to prevent corrupting
          // the note title with "Untitled" during note switches (key= prop causes remount).
          if (titleText) {
            let text = '';
            editor.state.doc.descendants((node) => {
              if (node.isText) {
                text += node.text ?? '';
              } else if (node.isBlock && text.length > 0 && !text.endsWith('\n')) {
                text += '\n';
              }
              return true;
            });
            console.log(`[TipTapEditor] Unmount: Saving note ${noteId} with title: "${titleText}"`);
            onTitleChange(noteId, titleText, text.trim());
          } else {
            console.log(
              `[TipTapEditor] Unmount: Skipping save for note ${noteId} - empty title (transitional state)`
            );
          }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- isLoadingRef.current is intentionally read at cleanup time
      } else if (noteId && isLoadingRef.current) {
        console.log(
          `[TipTapEditor] Unmount: Skipping save for note ${noteId} - still loading (preventing data corruption)`
        );
      }

      if (titleUpdateTimerRef.current) {
        clearTimeout(titleUpdateTimerRef.current);
      }
      if (doiCheckTimerRef.current) {
        clearTimeout(doiCheckTimerRef.current);
      }

      editor?.destroy();
      yDoc.destroy();
    };
  }, [editor, yDoc, noteId, onTitleChange]);

  // Note: Yjs updates, note loading/unloading, and focus-after-load are handled by useNoteSync
  // Note: Scroll/cursor state restoration and persistence are handled by useEditorStateRestoration
  // Note: Image drag-and-drop and keyboard shortcuts are handled by useEditorImages
  // Note: Comment handling is handled by useEditorComments

  // Keyboard shortcut for moving blocks (Alt+Up / Alt+Down)
  // This DOM-level handler is needed because on Mac, Option+Arrow keys are intercepted
  // by the browser for paragraph navigation before TipTap's keyboard shortcuts fire.
  // Using event.code instead of event.key ensures reliable detection on Mac.
  useEffect(() => {
    if (!editor) return;

    const handleMoveBlockKeyDown = (event: KeyboardEvent) => {
      // Only handle Alt+ArrowUp/Down (no other modifiers like Cmd/Ctrl/Shift)
      if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) {
        return;
      }

      if (event.code === 'ArrowUp') {
        const success = editor.commands.moveBlockUp();
        if (success) {
          event.preventDefault();
          event.stopPropagation();
        }
      } else if (event.code === 'ArrowDown') {
        const success = editor.commands.moveBlockDown();
        if (success) {
          event.preventDefault();
          event.stopPropagation();
        }
      }
    };

    // TipTap 3: editor.view throws if not mounted yet
    let editorDom: HTMLElement;
    try {
      editorDom = editor.view.dom;
    } catch {
      return; // Editor not mounted yet
    }
    editorDom.addEventListener('keydown', handleMoveBlockKeyDown);

    return () => {
      editorDom.removeEventListener('keydown', handleMoveBlockKeyDown);
    };
  }, [editor]);

  // Listen for View Note JSON menu event
  useEffect(() => {
    if (!editor || !noteId) return;

    const cleanup = window.electronAPI.menu.onViewItemJSON(() => {
      // Get the full item data from the database (not just editor content)
      void (async () => {
        try {
          // First try to get as a note
          let itemData = await window.electronAPI.note.getInfo(noteId);
          let itemType = 'Note';

          // If not found as a note, try as a task
          if (!itemData) {
            itemData = await window.electronAPI.task.get(noteId);
            itemType = 'Task';
          }

          if (itemData && !editor.isDestroyed) {
            // Include the editor content JSON as well
            const editorJSON = editor.getJSON();
            const fullItemData = {
              ...itemData,
              editorContent: editorJSON,
            };

            const itemTitle = itemData.title || noteId;
            void window.electronAPI.window.openJSONViewer(
              fullItemData,
              `${itemType}: ${itemTitle}`
            );
          } else {
            console.error('[ViewItemJSON] Item not found:', noteId);
          }
        } catch (error) {
          console.error('[ViewItemJSON] Error loading item data:', error);
        }
      })();
    });

    return cleanup;
  }, [editor, noteId]);

  // Note: Link popover effects are now managed by useEditorLinkPopovers
  // Note: handleLinkButtonClick is now provided by useEditorLinkPopovers

  /**
   * Handle image button click from toolbar
   * Opens file picker and inserts selected images
   */
  const handleImageButtonClick = async () => {
    if (!editor) return;

    try {
      // Get the active SD
      const sdId = await window.electronAPI.sd.getActive();
      if (!sdId) {
        console.error('[TipTapEditor] No active SD, cannot pick images');
        return;
      }

      // Open file picker and save selected images
      const imageIds = await window.electronAPI.image.pickAndSave(sdId);

      if (imageIds.length === 0) {
        // User canceled or no valid images selected
        return;
      }

      // Insert image nodes for each saved image
      // TipTap 3: editor.view throws if not mounted yet (shouldn't happen in click handler)
      let state, dispatch;
      try {
        ({ state, dispatch } = editor.view);
      } catch {
        console.error('[TipTapEditor] Editor view not available');
        return;
      }
      const imageNode = state.schema.nodes['notecoveImage'];
      if (!imageNode) return;

      let { tr } = state;
      for (const imageId of imageIds) {
        const node = imageNode.create({ imageId, sdId });
        tr = tr.replaceSelectionWith(node);
      }
      dispatch(tr);

      console.log('[TipTapEditor] Inserted', imageIds.length, 'images from toolbar button');
    } catch (err) {
      console.error('[TipTapEditor] Failed to pick and insert images:', err);
    }
  };

  /**
   * Handle PDF button click from toolbar
   * Opens file picker and inserts selected PDF
   */
  const handlePDFButtonClick = async () => {
    if (!editor || !noteId) return;

    try {
      // Get the active SD
      const sdId = await window.electronAPI.sd.getActive();
      if (!sdId) {
        console.error('[TipTapEditor] No active SD, cannot pick PDF');
        return;
      }

      // Open file picker and save selected PDF
      const pdfData = await window.electronAPI.attachment.pickAndAddPdf(itemType, noteId, sdId);

      if (!pdfData) {
        // User canceled or no valid PDF selected
        return;
      }

      // Insert PDF node
      // TipTap 3: editor.view throws if not mounted yet (shouldn't happen in click handler)
      let state, dispatch;
      try {
        ({ state, dispatch } = editor.view);
      } catch {
        console.error('[TipTapEditor] Editor view not available');
        return;
      }
      const pdfNode = state.schema.nodes['notecovePdf'];
      if (!pdfNode) return;

      const { tr } = state;
      const node = pdfNode.create({
        attachmentId: pdfData.attachmentId,
        sdId,
        filename: pdfData.filename,
        pageCount: pdfData.pageCount,
      });
      const newTr = tr.replaceSelectionWith(node);
      dispatch(newTr);

      console.log('[TipTapEditor] Inserted PDF from toolbar button:', pdfData.filename);
    } catch (err) {
      console.error('[TipTapEditor] Failed to pick and insert PDF:', err);
    }
  };

  /**
   * Handle video button click from toolbar
   * Opens file picker and inserts selected video
   */
  const handleVideoButtonClick = async () => {
    if (!editor || !noteId) return;

    try {
      // Get the active SD
      const sdId = await window.electronAPI.sd.getActive();
      if (!sdId) {
        console.error('[TipTapEditor] No active SD, cannot pick video');
        return;
      }

      // Open file picker and save selected video
      const videoData = await window.electronAPI.attachment.pickAndAddVideo(itemType, noteId, sdId);

      if (!videoData) {
        // User canceled or no valid video selected
        return;
      }

      // Insert video node
      // TipTap 3: editor.view throws if not mounted yet (shouldn't happen in click handler)
      let state, dispatch;
      try {
        ({ state, dispatch } = editor.view);
      } catch {
        console.error('[TipTapEditor] Editor view not available');
        return;
      }
      const videoNode = state.schema.nodes['notecoveVideo'];
      if (!videoNode) return;

      const { tr } = state;
      const node = videoNode.create({
        attachmentId: videoData.attachmentId,
        sdId,
        filename: videoData.filename,
      });
      const newTr = tr.replaceSelectionWith(node);
      dispatch(newTr);

      console.log('[TipTapEditor] Inserted video from toolbar button:', videoData.filename);
    } catch (err) {
      console.error('[TipTapEditor] Failed to pick and insert video:', err);
    }
  };

  /**
   * Handle file attachment button click from toolbar
   * Opens file picker and inserts selected file as a file attachment node
   */
  const handleFileButtonClick = async () => {
    if (!editor || !noteId) return;

    try {
      const sdId = await window.electronAPI.sd.getActive();
      if (!sdId) {
        console.error('[TipTapEditor] No active SD, cannot pick file');
        return;
      }

      const fileData = await window.electronAPI.attachment.pickAndAddFile(itemType, noteId, sdId);

      if (!fileData) {
        // User canceled or no valid file selected
        return;
      }

      let state, dispatch;
      try {
        ({ state, dispatch } = editor.view);
      } catch {
        console.error('[TipTapEditor] Editor view not available');
        return;
      }
      const fileNode = state.schema.nodes['notecoveFile'];
      if (!fileNode) return;

      const { tr } = state;
      const node = fileNode.create({
        attachmentId: fileData.attachmentId,
        sdId,
        filename: fileData.filename,
        mimeType: fileData.mimeType,
        size: fileData.size,
      });
      const newTr = tr.replaceSelectionWith(node);
      dispatch(newTr);

      console.log('[TipTapEditor] Inserted file from toolbar button:', fileData.filename);
    } catch (err) {
      console.error('[TipTapEditor] Failed to pick and insert file:', err);
      const message =
        err instanceof Error && err.message.startsWith('FILE_TOO_LARGE')
          ? err.message.replace('FILE_TOO_LARGE: ', '')
          : 'Could not attach file. Please try again.';
      window.alert(message);
    }
  };

  /**
   * Handle table button click from toolbar
   * Opens the table size picker dialog
   */
  const handleTableButtonClick = (buttonElement: HTMLElement) => {
    setTableSizePickerAnchor(buttonElement);
  };

  /**
   * Handle table size selection from picker
   * Inserts a table with the selected dimensions
   */
  const handleTableSizeSelect = (rows: number, cols: number) => {
    if (!editor) return;

    console.log('[TipTapEditor] Inserting table with dimensions:', rows, 'x', cols);
    editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
  };

  /**
   * Handle emoji button click from toolbar
   * Opens the emoji picker dialog
   */
  const handleEmojiButtonClick = () => {
    setEmojiPickerOpen(true);
  };

  /**
   * Handle emoji selection from picker
   * Inserts the emoji shortcode at the cursor position
   */
  const handleEmojiSelect = (emoji: { shortcode: string }) => {
    if (!editor) return;

    console.log('[TipTapEditor] Inserting emoji:', emoji.shortcode);

    // If opened from autocomplete, delete the autocomplete trigger text first
    if (emojiAutocompleteRange) {
      editor
        .chain()
        .focus()
        .deleteRange(emojiAutocompleteRange)
        .insertContent(`:${emoji.shortcode}: `)
        .run();
      setEmojiAutocompleteRange(null); // Clear the range
    } else {
      // Insert emoji as :shortcode: which will be rendered by the Emoji extension
      editor.chain().focus().insertContent(`:${emoji.shortcode}: `).run();
    }
  };

  /**
   * Handle date selection from date picker dialog
   * Replaces the date text at the stored position
   */
  const handleDateSelect = (newDate: string) => {
    if (!editor) return;

    const { from, to } = datePickerState;
    console.log('[TipTapEditor] Replacing date at', from, '-', to, 'with', newDate);

    // Replace the date text in the editor
    editor.chain().focus().deleteRange({ from, to }).insertContentAt(from, newDate).run();

    // Close the dialog
    setDatePickerState((prev) => ({ ...prev, open: false }));
  };

  /**
   * Handle date picker dialog close (cancelled)
   */
  const handleDatePickerClose = () => {
    setDatePickerState((prev) => ({ ...prev, open: false }));
  };

  /**
   * Handle mention popover close
   */
  const handleMentionPopoverClose = () => {
    setMentionPopoverState((prev) => ({ ...prev, open: false }));
  };

  /**
   * Handle search for notes mentioning a person from mention popover
   * Dispatches a custom event that NotesListPanel can listen to
   */
  const handleSearchMentions = (_handle: string, displayName: string) => {
    // Search for the display name (more likely to find matches)
    const searchQuery = displayName;
    console.log('[TipTapEditor] Search for notes mentioning:', searchQuery);

    // Dispatch custom event for NotesListPanel to handle
    const event = new CustomEvent('notecove:searchNotes', {
      detail: { query: searchQuery },
    });
    window.dispatchEvent(event);

    handleMentionPopoverClose();
  };

  // Note: Context menu handlers (handleContextMenu, handleContextMenuCut, etc.)
  // are now provided by useEditorContextMenu
  // Note: handleCmdK and handleCmdKRef effect are now managed by useEditorLinkPopovers

  return (
    <Box
      sx={getTipTapEditorStyles(theme, {
        strikethroughEnabled: strikethrough,
        fontFamily: fontFamilyCss,
        stickyToolbar,
        wideMode: widePageMode,
      })}
    >
      <EditorToolbar
        editor={editor}
        onLinkButtonClick={handleLinkButtonClick}
        onImageButtonClick={() => void handleImageButtonClick()}
        onPDFButtonClick={() => void handlePDFButtonClick()}
        onVideoButtonClick={() => void handleVideoButtonClick()}
        onFileButtonClick={() => void handleFileButtonClick()}
        onTableButtonClick={handleTableButtonClick}
        onEmojiButtonClick={handleEmojiButtonClick}
        onCommentButtonClick={handleCommentButtonClick}
        {...(onViewComments && { onViewCommentsClick: onViewComments })}
        hasTextSelection={hasTextSelection}
        commentCount={openCommentCount}
        hideCommentButtons={hideCommentButtons}
        sticky={stickyToolbar}
        widePageMode={widePageMode}
        widePageLoading={widePageLoading}
        onWidePageToggle={() => void toggleWidePage()}
        {...(onAttachmentsPanelClick && { onAttachmentsPanelClick })}
      />
      {/* Sync indicator - shows briefly when external updates arrive */}
      <Fade in={showSyncIndicator}>
        <Chip
          icon={<SyncIcon sx={{ fontSize: '0.9rem' }} />}
          label="Synced"
          size="small"
          color="primary"
          variant="outlined"
          sx={{
            position: 'absolute',
            top: 48, // Below toolbar
            right: 8,
            zIndex: 10,
            fontSize: '0.75rem',
            height: 24,
          }}
        />
      </Fade>
      {/* Empty state - shows when no note is selected */}
      {!noteId && (
        <Box
          data-testid="editor-empty-state"
          sx={{
            position: 'absolute',
            top: 48, // Below toolbar
            left: 0,
            right: 0,
            bottom: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'column',
            gap: 1,
            backgroundColor: theme.palette.background.default,
            zIndex: 5,
          }}
        >
          <Typography
            variant="h6"
            sx={{
              color: 'text.secondary',
            }}
          >
            Select a note to start editing
          </Typography>
        </Box>
      )}
      {/* Loading overlay - shows spinner while note is loading */}
      {/* unmountOnExit: without this, the indeterminate CircularProgress's CSS
          animation keeps running forever after fade-out (element stays in the
          DOM at opacity: 0 / visibility: hidden), which pins the renderer's
          compositor thread running full paint/commit cycles at the display
          refresh rate for every open note window even when nothing is visible. */}
      <Fade in={isLoading && !!noteId} unmountOnExit>
        <Box
          sx={{
            position: 'absolute',
            top: 48, // Below toolbar
            left: 0,
            right: 0,
            bottom: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor:
              theme.palette.mode === 'dark' ? 'rgba(0, 0, 0, 0.7)' : 'rgba(255, 255, 255, 0.8)',
            zIndex: 5,
          }}
        >
          <CircularProgress size={40} />
        </Box>
      </Fade>
      <Box
        ref={editorContainerRef}
        data-testid="editor-scroll-container"
        role="textbox"
        aria-label="Note editor"
        aria-multiline="true"
        sx={{
          // In sticky-toolbar mode content flows into the outer scroll container,
          // so we must not create an inner scroll layer here.
          ...(stickyToolbar ? {} : { flex: 1, overflow: 'auto' }),
          padding: 2,
          cursor: isLoading ? 'wait' : 'text',
        }}
        onClick={(e) => {
          // Only handle clicks on the Box itself (empty space), not on the editor content
          // Don't allow focus while loading

          if (e.target === e.currentTarget && editor && !isLoading) {
            const { from, to, empty } = editor.state.selection;
            if (DEBUG_SELECTION) {
              console.log(
                '[TipTapEditor] Box onClick. Selection:',
                `from=${from}, to=${to}, empty=${empty}`
              );
            }
            // Only focus at end if there's no active selection
            // This prevents clearing selection when user drags to select text and releases
            // the mouse outside the editor (in the Box padding area)
            if (empty) {
              if (DEBUG_SELECTION) {
                console.log('[TipTapEditor] No selection, focusing at end');
              }
              // Focus the editor and move cursor to the end
              editor.commands.focus('end');
            } else {
              if (DEBUG_SELECTION) {
                console.log('[TipTapEditor] Selection exists, not calling focus(end)');
              }
            }
          }
        }}
        onContextMenu={handleContextMenu}
      >
        <EditorContent editor={editor} />
      </Box>
      {showSearchPanel && onSearchPanelClose && onSearchTermChange && (
        <SearchPanel
          editor={editor}
          onClose={onSearchPanelClose}
          searchTerm={searchTerm}
          onSearchTermChange={onSearchTermChange}
          scrollContainerRef={editorContainerRef}
        />
      )}
      {/* Image lightbox - renders via portal */}
      <ImageLightbox />
      {/* PDF viewer - renders in modal */}
      <PDFViewerWrapper />
      {/* Image context menu */}
      <ImageContextMenu />
      {/* PDF context menu */}
      <PDFContextMenu />
      {/* Video context menu */}
      <VideoContextMenu />
      {/* File attachment context menu */}
      <FileAttachmentContextMenu />
      {/* Table size picker dialog */}
      <TableSizePickerDialog
        open={Boolean(tableSizePickerAnchor)}
        anchorEl={tableSizePickerAnchor}
        onClose={() => {
          setTableSizePickerAnchor(null);
        }}
        onSelect={handleTableSizeSelect}
      />
      {/* Emoji picker dialog */}
      <EmojiPicker
        open={emojiPickerOpen}
        onClose={() => {
          setEmojiPickerOpen(false);
          setEmojiAutocompleteRange(null); // Clear autocomplete range on close
        }}
        onSelect={handleEmojiSelect}
      />
      {/* Date picker dialog for editing dates */}
      <DatePickerDialog
        open={datePickerState.open}
        anchorEl={datePickerState.anchorEl}
        initialDate={datePickerState.initialDate}
        onSelect={handleDateSelect}
        onClose={handleDatePickerClose}
      />
      {/* Mention popover for user mentions */}
      {mentionPopoverState.open && mentionPopoverState.anchorEl && mentionPopoverState.attrs && (
        <Popper
          open
          anchorEl={mentionPopoverState.anchorEl}
          placement="bottom-start"
          style={{ zIndex: 1400 }}
        >
          <ClickAwayListener onClickAway={handleMentionPopoverClose}>
            <Box>
              <MentionPopover
                profileId={mentionPopoverState.attrs.profileId}
                handle={mentionPopoverState.attrs.handle}
                displayName={mentionPopoverState.attrs.displayName}
                onSearchMentions={handleSearchMentions}
                onClose={handleMentionPopoverClose}
              />
            </Box>
          </ClickAwayListener>
        </Popper>
      )}
      {/* Overlapping comments selection popover */}
      {overlapPopover && (
        <Popper
          open
          anchorEl={overlapPopover.anchorEl}
          placement="bottom-start"
          style={{ zIndex: 1400 }}
        >
          <ClickAwayListener onClickAway={closeOverlapPopover}>
            <Paper elevation={8} sx={{ minWidth: 180 }}>
              <Typography
                variant="caption"
                sx={{ px: 1.5, py: 0.75, display: 'block', color: 'text.secondary' }}
              >
                Select a comment:
              </Typography>
              <Divider />
              <List dense sx={{ py: 0.5 }}>
                {overlapPopover.threadIds.map((threadId, index) => (
                  <ListItemButton
                    key={threadId}
                    onClick={() => {
                      onCommentClick?.(threadId);
                      closeOverlapPopover();
                    }}
                    sx={{ py: 0.5 }}
                  >
                    <ListItemText
                      primary={`Comment ${index + 1}`}
                      secondary={`Thread: ${threadId.slice(0, 8)}...`}
                      slotProps={{
                        primary: { variant: 'body2' },
                        secondary: { variant: 'caption' },
                      }}
                    />
                  </ListItemButton>
                ))}
              </List>
            </Paper>
          </ClickAwayListener>
        </Popper>
      )}
      {/* Editor context menu */}
      {contextMenu !== null && (
        <Menu
          open
          onClose={handleContextMenuClose}
          anchorReference="anchorPosition"
          anchorPosition={{ top: contextMenu.y, left: contextMenu.x }}
        >
          {/* Open options — shown when right-clicking a note or task link */}
          {contextMenu.linkTarget && [
            ...linkOpenMenuItems({
              target: contextMenu.linkTarget,
              onOpen: getLinkOpenHandler(contextMenu.linkTarget),
              onDone: handleContextMenuClose,
            }),
            ...(editor && contextMenu.linkTarget.kind === 'task' && contextMenu.linkTarget.linkRange
              ? taskUnfurlMenuItems({
                  isUnfurled: isTaskLinkUnfurled(
                    editor.state,
                    contextMenu.linkTarget.linkRange.from,
                    contextMenu.linkTarget.linkRange.to
                  ),
                  anyUnfurled: getUnfurledTaskLinkRanges(editor.state).length > 0,
                  onToggle: () => {
                    const { from, to } = contextMenu.linkTarget!.linkRange!;
                    editor.commands.toggleTaskLinkUnfurl(from, to);
                  },
                  onToggleAll: () => {
                    if (getUnfurledTaskLinkRanges(editor.state).length > 0) {
                      editor.commands.collapseAllTaskLinks();
                    } else {
                      editor.commands.unfurlAllTaskLinks();
                    }
                  },
                  onDone: handleContextMenuClose,
                })
              : []),
            <Divider key="link-divider" />,
          ]}
          {/* Spell suggestions — shown above clipboard items when right-clicking a misspelled word */}
          {spellSuggestions && [
            ...(spellSuggestions.suggestions.length > 0
              ? spellSuggestions.suggestions.slice(0, 5).map((suggestion) => (
                  <MenuItem
                    key={suggestion}
                    onClick={() => handleContextMenuSuggestionAccept(suggestion)}
                    sx={{ fontWeight: 600 }}
                  >
                    {suggestion}
                  </MenuItem>
                ))
              : []),
            <MenuItem
              key="add-to-dictionary"
              onClick={() => void handleContextMenuAddToDictionary()}
            >
              Add to Dictionary
            </MenuItem>,
            <MenuItem key="ignore-word" onClick={() => void handleContextMenuIgnoreWord()}>
              Ignore Word
            </MenuItem>,
            <Divider key="spell-divider" />,
          ]}
          <MenuItem onClick={() => void handleContextMenuCut()}>Cut</MenuItem>
          <MenuItem onClick={() => void handleContextMenuCopy()}>Copy</MenuItem>
          <MenuItem onClick={() => void handleContextMenuPaste()}>Paste</MenuItem>
          <MenuItem onClick={() => void handleContextMenuPasteAsPlainText()}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
              <span>Paste without formatting</span>
              <Typography variant="caption" sx={{ ml: 2, color: 'text.secondary' }}>
                ⇧⌘V
              </Typography>
            </Box>
          </MenuItem>
          <Divider />
          <MenuItem
            onClick={() => {
              handleContextMenuClose();
              handleCommentButtonClick();
            }}
            disabled={!hasTextSelection}
          >
            <Box sx={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
              <span>Add Comment</span>
              <Typography variant="caption" sx={{ ml: 2, color: 'text.secondary' }}>
                ⌘⌥M
              </Typography>
            </Box>
          </MenuItem>
        </Menu>
      )}
    </Box>
  );
});

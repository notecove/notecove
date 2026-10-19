/**
 * PresentationWindow Component
 *
 * Fullscreen presentation mode for a note. Slides are delineated by H1 headings.
 * Speaker notes (:::speaker ... :::) are relayed to a companion SpeakerNotesWindow
 * via IPC.
 *
 * Navigation:
 *   ArrowRight / Space / Enter  → next slide
 *   ArrowLeft  / Backspace      → previous slide
 *   Click                       → next slide
 *   ESC                         → close window
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Box, Typography, CircularProgress } from '@mui/material';
import type { JSONContent } from '@tiptap/core';
import {
  TASK_LINK_PATTERN,
  LINK_WITH_HEADING_PATTERN,
  mergeSplitTaskLinkNodes,
} from '@notecove/shared';
import { parsePresentation, type Slide } from '../../utils/presentationParser';
import { SlideContentRenderer, type TaskLinkData } from './SlideContentRenderer';

/**
 * Walk a JSONContent tree and collect all notecoveImage nodes.
 */
function collectImageNodes(nodes: JSONContent[]): { imageId: string; sdId: string }[] {
  const result: { imageId: string; sdId: string }[] = [];
  const walk = (ns: JSONContent[]): void => {
    for (const n of ns) {
      if (n.type === 'notecoveImage') {
        const imageId = n.attrs?.['imageId'] as string | undefined;
        const sdId = n.attrs?.['sdId'] as string | undefined;
        if (imageId && sdId) result.push({ imageId, sdId });
      }
      if (n.content) walk(n.content);
    }
  };
  walk(nodes);
  return result;
}

/**
 * Preload all images referenced in the given slides, returning a map
 * from imageId → data URL.
 */
async function preloadImages(slides: Slide[]): Promise<Map<string, string>> {
  const allNodes = slides.flatMap((s) => s.bodyNodes);
  const imageRefs = collectImageNodes(allNodes);
  const map = new Map<string, string>();

  await Promise.allSettled(
    imageRefs.map(async ({ imageId, sdId }) => {
      try {
        const result = await window.electronAPI.media.getByRef(sdId, imageId);
        if (result) {
          map.set(imageId, result.dataUrl);
          return;
        }
        const thumbnail = await window.electronAPI.thumbnail.getDataUrl(sdId, imageId);
        if (thumbnail) {
          map.set(imageId, thumbnail);
          return;
        }
        const full = await window.electronAPI.image.getDataUrl(sdId, imageId);
        if (full) map.set(imageId, full);
      } catch {
        // Image not available — slide renderer will skip it
      }
    })
  );

  return map;
}

/**
 * Walk slide body nodes and collect all task IDs and note IDs referenced
 * via [[T:id|title]] and [[id|title]] patterns in text nodes.
 */
function collectLinkIds(slides: Slide[]): { taskIds: Set<string>; noteIds: Set<string> } {
  const taskIds = new Set<string>();
  const noteIds = new Set<string>();
  const taskRe = new RegExp(TASK_LINK_PATTERN.source, 'gi');
  const noteRe = new RegExp(LINK_WITH_HEADING_PATTERN.source, 'gi');

  const walk = (nodes: JSONContent[]): void => {
    for (const node of mergeSplitTaskLinkNodes(nodes)) {
      if (node.type === 'text' && node.text) {
        const text = node.text;
        for (const m of text.matchAll(taskRe)) {
          if (m[1]) taskIds.add(m[1]);
        }
        for (const m of text.matchAll(noteRe)) {
          if (m[1]) noteIds.add(m[1]);
        }
      }
      if (node.content) walk(node.content);
    }
  };

  walk(slides.flatMap((s) => s.bodyNodes));
  return { taskIds, noteIds };
}

/**
 * Pre-fetch live task data and note titles for all link chips in the presentation.
 */
async function preloadTasksAndNotes(
  slides: Slide[]
): Promise<{ taskData: Map<string, TaskLinkData>; noteTitles: Map<string, string> }> {
  const { taskIds, noteIds } = collectLinkIds(slides);
  const taskData = new Map<string, TaskLinkData>();
  const noteTitles = new Map<string, string>();

  await Promise.allSettled([
    ...Array.from(taskIds).map(async (id) => {
      try {
        const task = await window.electronAPI.task.get(id);
        if (task) taskData.set(id, { title: task.title, stateColor: task.stateColor });
      } catch {
        // unavailable — renderer will fall back to embedded title
      }
    }),
    ...Array.from(noteIds).map(async (id) => {
      try {
        const meta = await window.electronAPI.note.getMetadata(id);
        if (meta?.title) noteTitles.set(id, meta.title);
      } catch {
        // unavailable — renderer will fall back to embedded title
      }
    }),
  ]);

  return { taskData, noteTitles };
}

/**
 * Walk slide body nodes and collect all chip/auto link URLs from text marks.
 */
function collectLinkUrls(slides: Slide[]): Set<string> {
  const urls = new Set<string>();
  const walk = (nodes: JSONContent[]): void => {
    for (const node of nodes) {
      if (node.type === 'text' && node.marks) {
        for (const mark of node.marks) {
          if (mark.type === 'link') {
            const href = mark.attrs?.['href'] as string | undefined;
            const displayMode = mark.attrs?.['displayMode'] as string | undefined;
            if (href && displayMode !== 'link') urls.add(href);
          }
        }
      }
      if (node.content) walk(node.content);
    }
  };
  walk(slides.flatMap((s) => s.bodyNodes));
  return urls;
}

/**
 * Pre-fetch oEmbed page titles and site favicons for all chip links in the presentation.
 * Returns titles keyed by URL and favicons keyed by domain.
 */
async function preloadLinkMetadata(
  slides: Slide[]
): Promise<{ titles: Map<string, string>; favicons: Map<string, string> }> {
  const urls = collectLinkUrls(slides);
  const titles = new Map<string, string>();
  const favicons = new Map<string, string>();

  // Deduplicate domains for favicon fetches
  const domains = new Set<string>();
  for (const url of urls) {
    try {
      domains.add(new URL(url).hostname.replace(/^www\./, ''));
    } catch {
      // skip malformed URLs
    }
  }

  await Promise.allSettled([
    ...Array.from(urls).map(async (url) => {
      try {
        const result = await window.electronAPI.oembed.unfurl(url);
        if (result.success && result.data?.title) {
          titles.set(url, result.data.title);
        }
      } catch {
        // no title available — chip will show domain
      }
    }),
    ...Array.from(domains).map(async (domain) => {
      try {
        const dataUrl = await window.electronAPI.oembed.getFavicon(domain);
        if (dataUrl) favicons.set(domain, dataUrl);
      } catch {
        // favicon unavailable
      }
    }),
  ]);

  return { titles, favicons };
}

interface PresentationWindowProps {
  noteId: string;
}

export function PresentationWindow({ noteId }: PresentationWindowProps): React.ReactElement {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [slides, setSlides] = useState<Slide[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showEscToast, setShowEscToast] = useState(true);
  const [animDir, setAnimDir] = useState<'forward' | 'backward' | null>(null);
  const [imageDataUrls, setImageDataUrls] = useState<Map<string, string>>(new Map());
  const [taskData, setTaskData] = useState<Map<string, TaskLinkData>>(new Map());
  const [noteTitles, setNoteTitles] = useState<Map<string, string>>(new Map());
  const [linkTitles, setLinkTitles] = useState<Map<string, string>>(new Map());
  const [linkFavicons, setLinkFavicons] = useState<Map<string, string>>(new Map());
  const escToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load note and parse slides
  useEffect(() => {
    const loadSlides = async (): Promise<void> => {
      try {
        setLoading(true);
        setError(null);
        const notes = await window.electronAPI.export.getNotesForExport([noteId]);
        if (notes.length === 0 || !notes[0]) {
          throw new Error('Note not found');
        }
        const content = notes[0].content as JSONContent;
        const parsed = parsePresentation(content);
        const [images, links, linkMeta] = await Promise.all([
          preloadImages(parsed),
          preloadTasksAndNotes(parsed),
          preloadLinkMetadata(parsed),
        ]);
        setSlides(parsed);
        setImageDataUrls(images);
        setTaskData(links.taskData);
        setNoteTitles(links.noteTitles);
        setLinkTitles(linkMeta.titles);
        setLinkFavicons(linkMeta.favicons);
        setCurrentIndex(0);
        // Broadcast initial slide to speaker notes window
        void window.electronAPI.window.presentationSlideChanged(noteId, 0);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load note');
      } finally {
        setLoading(false);
      }
    };

    void loadSlides();
  }, [noteId]);

  // Auto-dismiss ESC toast after 3 seconds
  useEffect(() => {
    escToastTimerRef.current = setTimeout(() => {
      setShowEscToast(false);
    }, 3000);
    return () => {
      if (escToastTimerRef.current) clearTimeout(escToastTimerRef.current);
    };
  }, []);

  const navigateTo = useCallback(
    (index: number, dir: 'forward' | 'backward') => {
      if (slides.length === 0) return;
      const clamped = Math.max(0, Math.min(index, slides.length - 1));
      if (clamped === currentIndex) return;
      setAnimDir(dir);
      setCurrentIndex(clamped);
      void window.electronAPI.window.presentationSlideChanged(noteId, clamped);
    },
    [slides.length, currentIndex, noteId]
  );

  const goNext = useCallback(() => {
    navigateTo(currentIndex + 1, 'forward');
  }, [currentIndex, navigateTo]);

  const goPrev = useCallback(() => {
    navigateTo(currentIndex - 1, 'backward');
  }, [currentIndex, navigateTo]);

  // Keyboard navigation
  useEffect(() => {
    if (loading || slides.length === 0) return;

    const handleKeyDown = (e: KeyboardEvent): void => {
      switch (e.key) {
        case 'ArrowRight':
        case ' ':
        case 'Enter':
          e.preventDefault();
          goNext();
          break;
        case 'ArrowLeft':
        case 'Backspace':
          e.preventDefault();
          goPrev();
          break;
        case 'Escape':
          window.close();
          break;
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [loading, slides.length, goNext, goPrev]);

  // Listen for slide changes from other windows (e.g., speaker notes remote)
  useEffect(() => {
    const cleanup = window.electronAPI.window.onPresentationSlideChanged(
      (incomingNoteId: string, slideIndex: number) => {
        if (incomingNoteId === noteId) {
          setCurrentIndex(slideIndex);
        }
      }
    );
    return cleanup;
  }, [noteId]);

  // ── Loading ──────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <Box
        sx={{
          height: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: '#111',
        }}
      >
        <CircularProgress sx={{ color: 'white' }} />
      </Box>
    );
  }

  // ── Error ────────────────────────────────────────────────────────────────────
  if (error) {
    return (
      <Box
        sx={{
          height: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: '#111',
        }}
      >
        <Typography color="error">{error}</Typography>
      </Box>
    );
  }

  const slide = slides[currentIndex];

  return (
    <Box
      onClick={goNext}
      sx={{
        height: '100vh',
        width: '100vw',
        bgcolor: '#111',
        color: 'white',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        cursor: 'pointer',
        userSelect: 'none',
        position: 'relative',
      }}
    >
      {/* Slide content */}
      <Box
        key={currentIndex}
        data-animation-dir={animDir}
        sx={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          px: 8,
          py: 4,
          overflow: 'hidden',
          '@keyframes slideInForward': {
            from: { transform: 'translateX(60px)', opacity: 0 },
            to: { transform: 'translateX(0)', opacity: 1 },
          },
          '@keyframes slideInBackward': {
            from: { transform: 'translateX(-60px)', opacity: 0 },
            to: { transform: 'translateX(0)', opacity: 1 },
          },
          animation:
            animDir === 'forward'
              ? 'slideInForward 0.25s ease-out'
              : animDir === 'backward'
                ? 'slideInBackward 0.25s ease-out'
                : undefined,
        }}
      >
        {slide?.title && (
          <Typography
            variant="h2"
            sx={{
              fontWeight: 700,
              mb: 4,
              fontSize: 'clamp(2rem, 5vw, 4rem)',
              lineHeight: 1.2,
            }}
          >
            {slide.title}
          </Typography>
        )}
        {slide && (
          <SlideContentRenderer
            nodes={slide.bodyNodes}
            imageDataUrls={imageDataUrls}
            taskData={taskData}
            noteTitles={noteTitles}
            linkTitles={linkTitles}
            linkFavicons={linkFavicons}
          />
        )}
      </Box>

      {/* Slide counter */}
      <Box
        data-testid="slide-counter"
        sx={{
          position: 'absolute',
          bottom: 24,
          right: 32,
          color: 'rgba(255,255,255,0.6)',
          fontSize: '1rem',
          fontFamily: 'monospace',
          pointerEvents: 'none',
        }}
      >
        {currentIndex + 1} / {slides.length}
      </Box>

      {/* ESC toast */}
      {showEscToast && (
        <Box
          sx={{
            position: 'absolute',
            top: 24,
            left: '50%',
            transform: 'translateX(-50%)',
            bgcolor: 'rgba(255,255,255,0.15)',
            backdropFilter: 'blur(8px)',
            borderRadius: 2,
            px: 3,
            py: 1,
            color: 'rgba(255,255,255,0.9)',
            fontSize: '0.875rem',
            pointerEvents: 'none',
          }}
        >
          Press ESC to exit
        </Box>
      )}
    </Box>
  );
}

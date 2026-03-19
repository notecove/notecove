/**
 * SpeakerNotesWindow Component
 *
 * Companion window for Presentation Mode that displays speaker notes
 * for the current slide, rendered as a read-only TipTap editor so all
 * formatting (lists, bold, code blocks, etc.) is preserved.
 */

import React, { useState, useEffect, useRef } from 'react';
import { Box, Typography, CircularProgress } from '@mui/material';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import type { JSONContent } from '@tiptap/core';
import { parsePresentation, type Slide } from '../../utils/presentationParser';

export interface SpeakerNotesWindowProps {
  noteId: string;
}

/** Styles applied inside the read-only TipTap editor for dark mode legibility */
const speakerNotesEditorStyles = `
  .speaker-notes-editor .ProseMirror {
    outline: none;
    color: #e8e8e8;
    font-size: 1.05rem;
    line-height: 1.65;
    padding: 0;
  }
  .speaker-notes-editor .ProseMirror p {
    margin: 0 0 0.6em;
  }
  .speaker-notes-editor .ProseMirror h1,
  .speaker-notes-editor .ProseMirror h2,
  .speaker-notes-editor .ProseMirror h3,
  .speaker-notes-editor .ProseMirror h4 {
    color: #ffffff;
    font-weight: 600;
    margin: 0.8em 0 0.3em;
  }
  .speaker-notes-editor .ProseMirror ul,
  .speaker-notes-editor .ProseMirror ol {
    padding-left: 1.4em;
    margin: 0 0 0.6em;
  }
  .speaker-notes-editor .ProseMirror li {
    margin-bottom: 0.25em;
  }
  .speaker-notes-editor .ProseMirror strong {
    color: #ffffff;
  }
  .speaker-notes-editor .ProseMirror code {
    background: rgba(255,255,255,0.12);
    border-radius: 3px;
    padding: 0.1em 0.3em;
    font-family: monospace;
    font-size: 0.9em;
  }
  .speaker-notes-editor .ProseMirror pre {
    background: rgba(255,255,255,0.08);
    border-radius: 6px;
    padding: 0.8em 1em;
    overflow-x: auto;
    margin: 0.5em 0;
  }
  .speaker-notes-editor .ProseMirror pre code {
    background: none;
    padding: 0;
  }
  .speaker-notes-editor .ProseMirror blockquote {
    border-left: 3px solid rgba(255,255,255,0.3);
    padding-left: 0.8em;
    color: rgba(255,255,255,0.65);
    margin: 0.5em 0;
  }
  /* Task list checkboxes */
  .speaker-notes-editor .ProseMirror ul[data-type="taskList"] {
    list-style: none;
    padding-left: 0.2em;
  }
  .speaker-notes-editor .ProseMirror li[data-type="taskItem"] {
    display: flex;
    align-items: flex-start;
    gap: 0.5em;
    margin-bottom: 0.3em;
  }
  .speaker-notes-editor .ProseMirror li[data-type="taskItem"] > label {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    margin-top: 0.2em;
  }
  .speaker-notes-editor .ProseMirror li[data-type="taskItem"] > label input[type="checkbox"] {
    accent-color: #888;
    width: 1em;
    height: 1em;
    cursor: default;
  }
  .speaker-notes-editor .ProseMirror li[data-type="taskItem"][data-checked="true"] > div {
    opacity: 0.55;
    text-decoration: line-through;
  }
  /* Unsupported node types (images, tables, custom extensions) show a subtle
     placeholder so it's clear something is there but doesn't render fully */
  .speaker-notes-editor .ProseMirror [data-node-type],
  .speaker-notes-editor .ProseMirror figure {
    display: inline-block;
    border: 1px dashed rgba(255,255,255,0.25);
    border-radius: 4px;
    padding: 0.1em 0.5em;
    font-size: 0.8em;
    color: rgba(255,255,255,0.35);
    font-style: italic;
    margin: 0.2em 0;
  }
  /* Visible scrollbar in dark mode */
  .speaker-notes-scroll::-webkit-scrollbar {
    width: 8px;
  }
  .speaker-notes-scroll::-webkit-scrollbar-track {
    background: rgba(255,255,255,0.05);
    border-radius: 4px;
  }
  .speaker-notes-scroll::-webkit-scrollbar-thumb {
    background: rgba(255,255,255,0.25);
    border-radius: 4px;
  }
  .speaker-notes-scroll::-webkit-scrollbar-thumb:hover {
    background: rgba(255,255,255,0.45);
  }
`;

/** Read-only TipTap editor that renders speaker notes nodes */
function NotesEditor({ nodes }: { nodes: JSONContent[] }): React.ReactElement {
  const docContent: JSONContent = { type: 'doc', content: nodes };

  const editor = useEditor({
    editable: false,
    content: docContent,
    extensions: [StarterKit, TaskList, TaskItem.configure({ nested: true })],
  });

  // Update content when the slide changes
  useEffect(() => {
    if (editor && !editor.isDestroyed) {
      editor.commands.setContent({ type: 'doc', content: nodes });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, editor]);

  return (
    <Box className="speaker-notes-editor" sx={{ flex: 1 }}>
      <EditorContent editor={editor} />
    </Box>
  );
}

export function SpeakerNotesWindow({ noteId }: SpeakerNotesWindowProps): React.ReactElement {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [slides, setSlides] = useState<Slide[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  // Track the previous index to detect actual changes
  const prevIndexRef = useRef<number | null>(null);

  // Load note and parse slides; also fetch current slide index to avoid race condition
  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        setLoading(true);
        setError(null);

        const [notes, currentSlide] = await Promise.all([
          window.electronAPI.export.getNotesForExport([noteId]),
          window.electronAPI.window.getPresentationCurrentSlide(noteId),
        ]);

        if (notes.length === 0 || !notes[0]) {
          throw new Error('Note not found');
        }

        const content = notes[0].content as JSONContent;
        const parsed = parsePresentation(content);
        setSlides(parsed);
        setCurrentIndex(currentSlide);
        prevIndexRef.current = currentSlide;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load note');
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [noteId]);

  // Listen for slide changes from the presentation window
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

  if (loading) {
    return (
      <Box
        sx={{
          height: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: '#1a1a1a',
        }}
      >
        <CircularProgress sx={{ color: 'white' }} />
      </Box>
    );
  }

  if (error) {
    return (
      <Box
        sx={{
          height: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: '#1a1a1a',
        }}
      >
        <Typography color="error">{error}</Typography>
      </Box>
    );
  }

  const slide = slides[currentIndex];

  return (
    <Box
      sx={{
        height: '100vh',
        bgcolor: '#1a1a1a',
        color: 'white',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        p: 3,
      }}
    >
      <style>{speakerNotesEditorStyles}</style>

      {/* Current slide heading */}
      <Typography
        variant="overline"
        sx={{ color: 'rgba(255,255,255,0.4)', mb: 0.5, letterSpacing: 2 }}
      >
        Current Slide
      </Typography>
      <Typography variant="h6" sx={{ mb: 2, color: 'rgba(255,255,255,0.85)', fontWeight: 600 }}>
        {slide?.title || '(untitled)'}
      </Typography>

      {/* Divider */}
      <Box sx={{ borderTop: '1px solid rgba(255,255,255,0.15)', mb: 2 }} />

      {/* Speaker notes */}
      <Typography
        variant="overline"
        sx={{ color: 'rgba(255,255,255,0.4)', mb: 1, letterSpacing: 2 }}
      >
        Speaker Notes
      </Typography>

      {slide?.speakerNotesNodes && slide.speakerNotesNodes.length > 0 ? (
        <Box
          className="speaker-notes-scroll"
          sx={{ flex: 1, overflow: 'auto', scrollbarColor: 'rgba(255,255,255,0.25) transparent' }}
        >
          <NotesEditor nodes={slide.speakerNotesNodes} />
        </Box>
      ) : (
        <Typography sx={{ color: 'rgba(255,255,255,0.35)', fontStyle: 'italic' }}>
          (no speaker notes)
        </Typography>
      )}
    </Box>
  );
}

/**
 * Reference Library Dialog
 *
 * A searchable list of all references for the active SD.
 * Shows title, authors, year, and citekey in a list; clicking an entry
 * opens a detail pane with the full record (abstract, DOI/URL link, etc.).
 *
 * Opened via Cmd+Shift+R or from the BibTeX settings tab.
 */

import React, { useEffect, useState, useMemo } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  Box,
  TextField,
  Typography,
  List,
  ListItemButton,
  Divider,
  IconButton,
  Chip,
  Link,
  InputAdornment,
} from '@mui/material';
import {
  Close as CloseIcon,
  Search as SearchIcon,
  MenuBook as ReferenceIcon,
  ArrowBack as BackIcon,
} from '@mui/icons-material';
import type { ReferenceCacheData } from '../../types/electron/reference-types';

interface ReferenceLibraryDialogProps {
  open: boolean;
  onClose: () => void;
  sdId: string | null | undefined;
}

function parseAuthors(authorsJson: string): string[] {
  try {
    return JSON.parse(authorsJson) as string[];
  } catch {
    return [];
  }
}

function authorsDisplay(authors: string[]): string {
  if (authors.length === 0) return '';
  if (authors.length <= 2) return authors.join(', ');
  return `${authors[0]}, et al.`;
}

// ─── Detail View ─────────────────────────────────────────────────────────────

interface ReferenceDetailProps {
  ref: ReferenceCacheData;
  onBack: () => void;
}

const ReferenceDetail: React.FC<ReferenceDetailProps> = ({ ref, onBack }) => {
  const authors = parseAuthors(ref.authorsJson);

  return (
    <Box sx={{ p: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
        <IconButton size="small" onClick={onBack} aria-label="Back to list">
          <BackIcon fontSize="small" />
        </IconButton>
        <Typography variant="caption" color="text.secondary">
          Back to list
        </Typography>
      </Box>

      <Typography variant="h6" sx={{ lineHeight: 1.3, mb: 1 }}>
        {ref.title || `@${ref.citekey}`}
      </Typography>

      <Chip
        label={`@${ref.citekey}`}
        size="small"
        variant="outlined"
        color="info"
        sx={{ fontFamily: 'monospace', mb: 1.5 }}
      />

      {authors.length > 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
          {authors.join(', ')}
        </Typography>
      )}

      {(ref.year != null || ref.journal) && (
        <Typography variant="body2" color="text.secondary" fontStyle="italic" sx={{ mb: 1 }}>
          {[ref.journal, ref.year != null ? String(ref.year) : null].filter(Boolean).join(' · ')}
        </Typography>
      )}

      {ref.abstract && (
        <>
          <Divider sx={{ my: 1.5 }} />
          <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.6 }}>
            {ref.abstract}
          </Typography>
        </>
      )}

      {(ref.doi || ref.url) && (
        <>
          <Divider sx={{ my: 1.5 }} />
          {ref.doi ? (
            <Typography variant="body2">
              <Link
                component="button"
                underline="hover"
                onClick={() => {
                  void window.electronAPI.shell.openExternal(`https://doi.org/${ref.doi}`);
                }}
              >
                doi:{ref.doi}
              </Link>
            </Typography>
          ) : (
            <Typography variant="body2">
              <Link
                component="button"
                underline="hover"
                onClick={() => {
                  void window.electronAPI.shell.openExternal(ref.url);
                }}
              >
                {ref.url}
              </Link>
            </Typography>
          )}
        </>
      )}
    </Box>
  );
};

// ─── Main Dialog ─────────────────────────────────────────────────────────────

export const ReferenceLibraryDialog: React.FC<ReferenceLibraryDialogProps> = ({
  open,
  onClose,
  sdId,
}) => {
  const [references, setReferences] = useState<ReferenceCacheData[]>([]);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<ReferenceCacheData | null>(null);

  useEffect(() => {
    if (!open || !sdId) {
      setReferences([]);
      setSelected(null);
      setQuery('');
      return;
    }
    void window.electronAPI.reference
      .listBySD(sdId)
      .then((refs) => setReferences(refs.filter((r) => !r.deleted)));
  }, [open, sdId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return references;
    return references.filter((r) => {
      const authors = parseAuthors(r.authorsJson).join(' ').toLowerCase();
      return (
        r.title.toLowerCase().includes(q) ||
        r.citekey.toLowerCase().includes(q) ||
        authors.includes(q) ||
        String(r.year ?? '').includes(q)
      );
    });
  }, [references, query]);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, pb: 1 }}>
        <ReferenceIcon fontSize="small" color="action" />
        <Box sx={{ flex: 1 }}>
          Reference Library
          {references.length > 0 && (
            <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
              {references.length} reference{references.length !== 1 ? 's' : ''}
            </Typography>
          )}
        </Box>
        <IconButton size="small" onClick={onClose} edge="end">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ p: 0, display: 'flex', flexDirection: 'column', minHeight: 400 }}>
        {selected ? (
          <ReferenceDetail ref={selected} onBack={() => setSelected(null)} />
        ) : (
          <>
            <Box sx={{ px: 2, pt: 1, pb: 1.5 }}>
              <TextField
                fullWidth
                size="small"
                placeholder="Search by title, author, citekey, year…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" color="action" />
                    </InputAdornment>
                  ),
                }}
              />
            </Box>

            {filtered.length === 0 ? (
              <Box
                sx={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  p: 4,
                }}
              >
                <Typography variant="body2" color="text.secondary">
                  {references.length === 0
                    ? 'No references in this storage directory.'
                    : 'No matches for your search.'}
                </Typography>
              </Box>
            ) : (
              <List dense disablePadding sx={{ overflow: 'auto', flex: 1 }}>
                {filtered.map((ref, i) => {
                  const authors = parseAuthors(ref.authorsJson);
                  const meta = [authorsDisplay(authors), ref.year != null ? String(ref.year) : null]
                    .filter(Boolean)
                    .join(', ');
                  return (
                    <React.Fragment key={ref.id}>
                      {i > 0 && <Divider component="li" />}
                      <ListItemButton
                        onClick={() => setSelected(ref)}
                        sx={{ py: 1, px: 2, alignItems: 'flex-start' }}
                      >
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Typography
                            variant="body2"
                            fontWeight={500}
                            sx={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {ref.title || `@${ref.citekey}`}
                          </Typography>
                          {meta && (
                            <Typography
                              variant="caption"
                              color="text.secondary"
                              sx={{ display: 'block' }}
                            >
                              {meta}
                            </Typography>
                          )}
                        </Box>
                        <Chip
                          label={`@${ref.citekey}`}
                          size="small"
                          variant="outlined"
                          sx={{ ml: 1, fontFamily: 'monospace', fontSize: '0.7rem', flexShrink: 0 }}
                        />
                      </ListItemButton>
                    </React.Fragment>
                  );
                })}
              </List>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

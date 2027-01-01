/**
 * Reference Library Dialog
 *
 * A searchable list of all references for the active SD.
 * Shows title, authors, year, and citekey in a list; clicking an entry
 * opens a detail pane with the full record (abstract, DOI/URL link, etc.).
 *
 * Opened via Cmd+Shift+R or from the BibTeX settings tab.
 */

import { DialogHeader } from '../DialogHeader/DialogHeader';
import React, { useEffect, useState, useMemo, useCallback } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Box,
  TextField,
  Typography,
  List,
  ListItem,
  ListItemButton,
  Divider,
  IconButton,
  Chip,
  Link,
  InputAdornment,
  Button,
  Tooltip,
  Alert,
} from '@mui/material';
import {
  Close as CloseIcon,
  Search as SearchIcon,
  MenuBook as ReferenceIcon,
  ArrowBack as BackIcon,
  Delete as DeleteIcon,
  CleaningServices as DedupeIcon,
  Warning as WarningIcon,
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

/** Compute which ref IDs are duplicates (not the keeper) and which are keepers. */
function computeDedupPlan(references: ReferenceCacheData[]): {
  toDelete: ReferenceCacheData[];
  toKeep: Set<string>; // IDs of the keeper per citekey group
  dupCitekeys: Set<string>; // citekeys that have duplicates
} {
  const groups = new Map<string, ReferenceCacheData[]>();
  for (const ref of references) {
    const g = groups.get(ref.citekey) ?? [];
    g.push(ref);
    groups.set(ref.citekey, g);
  }
  const toDelete: ReferenceCacheData[] = [];
  const toKeep = new Set<string>();
  const dupCitekeys = new Set<string>();
  for (const group of groups.values()) {
    if (group.length <= 1) continue;
    dupCitekeys.add(group[0]!.citekey);
    // Sort by modified desc — most recent survives
    const sorted = [...group].sort((a, b) => b.modified - a.modified);
    toKeep.add(sorted[0]!.id);
    for (const ref of sorted.slice(1)) toDelete.push(ref);
  }
  return { toDelete, toKeep, dupCitekeys };
}

// ─── Dedup Confirmation Dialog ────────────────────────────────────────────────

interface DedupConfirmDialogProps {
  toDelete: ReferenceCacheData[];
  onConfirm: () => void;
  onCancel: () => void;
}

const DedupConfirmDialog: React.FC<DedupConfirmDialogProps> = ({
  toDelete,
  onConfirm,
  onCancel,
}) => (
  <Dialog open onClose={onCancel} maxWidth="sm" fullWidth>
    <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      <WarningIcon color="warning" fontSize="small" />
      Remove Duplicate References
    </DialogTitle>
    <DialogContent>
      <Typography variant="body2" sx={{ mb: 2 }}>
        The following {toDelete.length} reference{toDelete.length !== 1 ? 's' : ''} will be
        permanently deleted. For each citekey the most recently modified entry is kept.
      </Typography>
      <List dense disablePadding>
        {toDelete.map((ref, i) => {
          const authors = parseAuthors(ref.authorsJson);
          const meta = [authorsDisplay(authors), ref.year != null ? String(ref.year) : null]
            .filter(Boolean)
            .join(', ');
          return (
            <React.Fragment key={ref.id}>
              {/* Divider's `role="separator"` overrides its <li> tag's implicit
                  listitem semantics (axe "list" rule, WCAG 1.3.1), so it's
                  wrapped in a plain <li> (via Box) instead. */}
              {i > 0 && (
                <Box component="li" sx={{ listStyle: 'none' }}>
                  <Divider />
                </Box>
              )}
              <ListItem sx={{ py: 0.75, px: 0, alignItems: 'flex-start' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography
                    variant="body2"
                    sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  >
                    {ref.title || `@${ref.citekey}`}
                  </Typography>
                  {meta && (
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                        display: 'block',
                      }}
                    >
                      {meta}
                    </Typography>
                  )}
                  <Typography
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    Modified: {new Date(ref.modified).toLocaleString()}
                  </Typography>
                </Box>
                <Chip
                  label={`@${ref.citekey}`}
                  size="small"
                  variant="outlined"
                  color="warning"
                  sx={{ ml: 1, fontFamily: 'monospace', fontSize: '0.7rem', flexShrink: 0 }}
                />
              </ListItem>
            </React.Fragment>
          );
        })}
      </List>
    </DialogContent>
    <DialogActions>
      <Button onClick={onCancel}>Cancel</Button>
      <Button onClick={onConfirm} color="error" variant="contained">
        Delete {toDelete.length} reference{toDelete.length !== 1 ? 's' : ''}
      </Button>
    </DialogActions>
  </Dialog>
);

// ─── Detail View ─────────────────────────────────────────────────────────────

interface ReferenceDetailProps {
  reference: ReferenceCacheData;
  isDuplicate: boolean;
  onBack: () => void;
  onDelete: (ref: ReferenceCacheData) => void;
}

const ReferenceDetail: React.FC<ReferenceDetailProps> = ({
  reference,
  isDuplicate,
  onBack,
  onDelete,
}) => {
  const authors = parseAuthors(reference.authorsJson);

  return (
    <Box sx={{ p: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
        <IconButton size="small" onClick={onBack} aria-label="Back to list">
          <BackIcon fontSize="small" />
        </IconButton>
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            flex: 1,
          }}
        >
          Back to list
        </Typography>
        <Tooltip title="Delete reference">
          <IconButton
            size="small"
            color="error"
            onClick={() => onDelete(reference)}
            aria-label="Delete reference"
          >
            <DeleteIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>

      {isDuplicate && (
        <Alert severity="warning" sx={{ mb: 1.5 }}>
          This citekey has duplicates in the library.
        </Alert>
      )}

      <Typography variant="h6" sx={{ lineHeight: 1.3, mb: 1 }}>
        {reference.title || `@${reference.citekey}`}
      </Typography>

      <Chip
        label={`@${reference.citekey}`}
        size="small"
        variant="outlined"
        color="info"
        sx={{ fontFamily: 'monospace', mb: 1.5 }}
      />

      {authors.length > 0 && (
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            mb: 0.5,
          }}
        >
          {authors.join(', ')}
        </Typography>
      )}

      {(reference.year != null || reference.journal) && (
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            fontStyle: 'italic',
            mb: 1,
          }}
        >
          {[reference.journal, reference.year != null ? String(reference.year) : null]
            .filter(Boolean)
            .join(' · ')}
        </Typography>
      )}

      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
          display: 'block',
          mb: 1,
        }}
      >
        Modified: {new Date(reference.modified).toLocaleString()}
      </Typography>

      {reference.abstract && (
        <>
          <Divider sx={{ my: 1.5 }} />
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              lineHeight: 1.6,
            }}
          >
            {reference.abstract}
          </Typography>
        </>
      )}

      {(reference.doi || reference.url) && (
        <>
          <Divider sx={{ my: 1.5 }} />
          {reference.doi ? (
            <Typography variant="body2">
              <Link
                component="button"
                underline="hover"
                onClick={() => {
                  void window.electronAPI.shell.openExternal(`https://doi.org/${reference.doi}`);
                }}
              >
                doi:{reference.doi}
              </Link>
            </Typography>
          ) : (
            <Typography variant="body2">
              <Link
                component="button"
                underline="hover"
                onClick={() => {
                  void window.electronAPI.shell.openExternal(reference.url);
                }}
              >
                {reference.url}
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
  const [dedupConfirm, setDedupConfirm] = useState(false);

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

  const handleDelete = useCallback(
    async (ref: ReferenceCacheData) => {
      if (!sdId) return;
      await window.electronAPI.reference.delete(sdId, ref.id);
      setReferences((prev) => prev.filter((r) => r.id !== ref.id));
      setSelected(null);
    },
    [sdId]
  );

  const { toDelete, dupCitekeys } = useMemo(() => computeDedupPlan(references), [references]);

  const handleDedupConfirm = useCallback(async () => {
    if (!sdId) return;
    setDedupConfirm(false);
    await Promise.all(toDelete.map((ref) => window.electronAPI.reference.delete(sdId, ref.id)));
    const deletedIds = new Set(toDelete.map((r) => r.id));
    setReferences((prev) => prev.filter((r) => !deletedIds.has(r.id)));
    if (selected && deletedIds.has(selected.id)) setSelected(null);
  }, [sdId, toDelete, selected]);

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
    <>
      <Dialog
        open={open}
        onClose={onClose}
        maxWidth="sm"
        fullWidth
        aria-labelledby="reference-library-title"
      >
        <DialogHeader
          titleId="reference-library-title"
          title="Reference Library"
          icon={<ReferenceIcon fontSize="small" color="action" aria-hidden="true" />}
          sx={{ pb: 1 }}
          actions={
            <>
              {references.length > 0 && (
                <Typography
                  component="span"
                  variant="caption"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  {references.length} reference{references.length !== 1 ? 's' : ''}
                </Typography>
              )}
              {toDelete.length > 0 && (
                <Tooltip title="Review and remove duplicate citekeys">
                  <Button
                    size="small"
                    color="warning"
                    startIcon={<DedupeIcon fontSize="small" />}
                    onClick={() => setDedupConfirm(true)}
                    sx={{ mr: 0.5 }}
                  >
                    {toDelete.length} duplicate{toDelete.length !== 1 ? 's' : ''}
                  </Button>
                </Tooltip>
              )}
              <IconButton size="small" onClick={onClose} edge="end" aria-label="Close">
                <CloseIcon fontSize="small" />
              </IconButton>
            </>
          }
        />

        <DialogContent sx={{ p: 0, display: 'flex', flexDirection: 'column', minHeight: 400 }}>
          {selected ? (
            <ReferenceDetail
              reference={selected}
              isDuplicate={dupCitekeys.has(selected.citekey)}
              onBack={() => setSelected(null)}
              onDelete={(ref) => void handleDelete(ref)}
            />
          ) : (
            <>
              <Box sx={{ px: 2, pt: 1, pb: 1.5 }}>
                <TextField
                  fullWidth
                  size="small"
                  placeholder="Search by title, author, citekey, year…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  // Opened by a user action; moving focus to the field is the expected behavior
                  // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
                  autoFocus
                  slotProps={{
                    input: {
                      startAdornment: (
                        <InputAdornment position="start">
                          <SearchIcon fontSize="small" color="action" />
                        </InputAdornment>
                      ),
                    },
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
                  <Typography
                    variant="body2"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    {references.length === 0
                      ? 'No references in this storage directory.'
                      : 'No matches for your search.'}
                  </Typography>
                </Box>
              ) : (
                <List dense disablePadding sx={{ overflow: 'auto', flex: 1 }}>
                  {filtered.map((ref, i) => {
                    const authors = parseAuthors(ref.authorsJson);
                    const meta = [
                      authorsDisplay(authors),
                      ref.year != null ? String(ref.year) : null,
                    ]
                      .filter(Boolean)
                      .join(', ');
                    const isDup = dupCitekeys.has(ref.citekey);
                    return (
                      <React.Fragment key={ref.id}>
                        {/* A <ul> may only directly contain <li> elements (axe
                            "list" rule, WCAG 1.3.1). ListItemButton alone renders
                            a <div>, so it's wrapped in a disablePadding ListItem
                            (li) below. Divider's `role="separator"` also overrides
                            its <li> tag's implicit listitem semantics, which axe
                            treats the same as a non-li direct child — so it's
                            wrapped in a plain <li> (via Box) too. */}
                        {i > 0 && (
                          <Box component="li" sx={{ listStyle: 'none' }}>
                            <Divider />
                          </Box>
                        )}
                        <ListItem disablePadding>
                          <ListItemButton
                            onClick={() => setSelected(ref)}
                            sx={{ py: 1, px: 2, alignItems: 'flex-start' }}
                          >
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                              <Typography
                                variant="body2"
                                sx={{
                                  fontWeight: 500,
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
                                  sx={{
                                    color: 'text.secondary',
                                    display: 'block',
                                  }}
                                >
                                  {meta}
                                </Typography>
                              )}
                            </Box>
                            <Box sx={{ display: 'flex', gap: 0.5, ml: 1, flexShrink: 0 }}>
                              {isDup && (
                                <Chip
                                  label="dup"
                                  size="small"
                                  color="warning"
                                  variant="outlined"
                                  icon={<WarningIcon />}
                                  sx={{ fontSize: '0.65rem', height: 20 }}
                                />
                              )}
                              <Chip
                                label={`@${ref.citekey}`}
                                size="small"
                                variant="outlined"
                                sx={{ fontFamily: 'monospace', fontSize: '0.7rem' }}
                              />
                            </Box>
                          </ListItemButton>
                        </ListItem>
                      </React.Fragment>
                    );
                  })}
                </List>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {dedupConfirm && (
        <DedupConfirmDialog
          toDelete={toDelete}
          onConfirm={() => void handleDedupConfirm()}
          onCancel={() => setDedupConfirm(false)}
        />
      )}
    </>
  );
};

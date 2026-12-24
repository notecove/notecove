/**
 * ColumnSortEditor Component
 *
 * Edits a board column's sort (GH #54): up to two keys, each with a direction worded for the key
 * ("Highest first", "Oldest first", ...). Controlled by the column's JSON sort string; reports
 * `undefined` when no key is chosen. Labels come from shared so iOS and desktop agree.
 */

import { Box, MenuItem, TextField, Typography } from '@mui/material';
import {
  COLUMN_SORT_KEY_LABELS,
  columnSortDirectionLabel,
  parseColumnSort,
  serializeColumnSort,
  type ColumnSortCriterion,
  type ColumnSortDirection,
  type ColumnSortKey,
  type TagSortMode,
} from '@notecove/shared';

interface ColumnSortEditorProps {
  /** The column's stored sort JSON, if any */
  sort: string | undefined;
  /** Called with the new sort JSON, or undefined when the column is no longer sorted */
  onChange: (sort: string | undefined) => void;
}

const KEYS: ColumnSortKey[] = ['priority', 'created', 'modified', 'type', 'state', 'tag'];
const DIRECTIONS: ColumnSortDirection[] = ['asc', 'desc'];
const TAG_MODE_LABELS: Record<TagSortMode, string> = {
  numeric: 'Numeric',
  natural: 'Natural',
  lexical: 'Lexical',
};
const NONE = '';

function newCriterion(key: ColumnSortKey): ColumnSortCriterion {
  return key === 'tag'
    ? { key, direction: 'asc', tagPrefix: '', tagMode: 'numeric' }
    : { key, direction: 'asc' };
}

interface RowProps {
  label: string;
  noneLabel: string;
  criterion: ColumnSortCriterion | undefined;
  excludeKey: ColumnSortKey | undefined;
  onChange: (criterion: ColumnSortCriterion | undefined) => void;
}

function SortRow({ label, noneLabel, criterion, excludeKey, onChange }: RowProps) {
  return (
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'flex-start' }}>
      <TextField
        select
        size="small"
        label={label}
        value={criterion?.key ?? NONE}
        onChange={(e) => {
          const key = e.target.value;
          onChange(key === NONE ? undefined : newCriterion(key as ColumnSortKey));
        }}
        sx={{ minWidth: 160 }}
        // displayEmpty shows "No sort" / "None" for the empty value, so the label must stay
        // shrunk onto the border or it draws over that text (GH #61)
        slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
      >
        <MenuItem value={NONE}>{noneLabel}</MenuItem>
        {KEYS.filter((k) => k !== excludeKey).map((key) => (
          <MenuItem key={key} value={key}>
            {COLUMN_SORT_KEY_LABELS[key]}
          </MenuItem>
        ))}
      </TextField>

      {criterion && (
        <TextField
          select
          size="small"
          label={`${label} direction`}
          value={criterion.direction}
          onChange={(e) =>
            onChange({ ...criterion, direction: e.target.value as ColumnSortDirection })
          }
          sx={{ minWidth: 190 }}
        >
          {DIRECTIONS.map((direction) => (
            <MenuItem key={direction} value={direction}>
              {columnSortDirectionLabel(criterion.key, direction)}
            </MenuItem>
          ))}
        </TextField>
      )}

      {criterion?.key === 'tag' && (
        <>
          <TextField
            size="small"
            label={`${label} tag prefix`}
            placeholder="#pr-"
            value={criterion.tagPrefix ?? ''}
            onChange={(e) => onChange({ ...criterion, tagPrefix: e.target.value })}
            sx={{ width: 160 }}
          />
          <TextField
            select
            size="small"
            label={`${label} tag mode`}
            value={criterion.tagMode ?? 'numeric'}
            onChange={(e) => onChange({ ...criterion, tagMode: e.target.value as TagSortMode })}
            sx={{ minWidth: 130 }}
          >
            {(Object.keys(TAG_MODE_LABELS) as TagSortMode[]).map((mode) => (
              <MenuItem key={mode} value={mode}>
                {TAG_MODE_LABELS[mode]}
              </MenuItem>
            ))}
          </TextField>
        </>
      )}
    </Box>
  );
}

export function ColumnSortEditor({ sort, onChange }: ColumnSortEditorProps) {
  const criteria = parseColumnSort(sort)?.criteria ?? [];
  const first = criteria[0];
  const second = criteria[1];

  const emit = (next: Array<ColumnSortCriterion | undefined>) => {
    const kept = next.filter((c): c is ColumnSortCriterion => c !== undefined);
    onChange(kept.length === 0 ? undefined : serializeColumnSort({ criteria: kept }));
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Typography variant="subtitle2">Sort cards</Typography>
      <SortRow
        label="Sort by"
        noneLabel="No sort"
        criterion={first}
        excludeKey={undefined}
        onChange={(c) => emit(c ? [c, second?.key === c.key ? undefined : second] : [])}
      />
      {first && (
        <SortRow
          label="Then by"
          noneLabel="None"
          criterion={second}
          excludeKey={first.key}
          onChange={(c) => emit([first, c])}
        />
      )}
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {first
          ? 'Manual ordering is off for this column while it is sorted. Cards without a value sort last.'
          : 'Without a sort, cards keep the order you drag them into.'}
      </Typography>
    </Box>
  );
}

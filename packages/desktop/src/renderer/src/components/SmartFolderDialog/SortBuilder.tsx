/**
 * SortBuilder Component
 *
 * UI for configuring smart folder sort settings (primary + optional secondary).
 */

import React from 'react';
import {
  Box,
  FormControl,
  InputLabel,
  Select,
  ToggleButtonGroup,
  ToggleButton,
  Typography,
} from '@mui/material';
import type { SortConfig, SortField } from '@notecove/shared';

interface SortBuilderProps {
  value: SortConfig;
  onChange: (config: SortConfig) => void;
}

const SORT_FIELDS: { value: SortField; label: string }[] = [
  { value: 'modified', label: 'Modified' },
  { value: 'created', label: 'Created' },
  { value: 'title', label: 'Title' },
  { value: 'state', label: 'State' },
  { value: 'priority', label: 'Priority' },
  { value: 'type', label: 'Type' },
  { value: 'project', label: 'Project' },
  { value: 'manual', label: 'Manual' },
];

export const SortBuilder: React.FC<SortBuilderProps> = ({ value, onChange }) => {
  const handleFieldChange = (field: SortField) => {
    const updated: SortConfig = { ...value, field };
    // Clear secondary when switching to manual
    if (field === 'manual') {
      delete updated.secondaryField;
      delete updated.secondaryDirection;
    }
    onChange(updated);
  };

  const handleDirectionChange = (direction: 'asc' | 'desc') => {
    onChange({ ...value, direction });
  };

  const handleSecondaryFieldChange = (field: string) => {
    if (field === 'none') {
      const updated = { ...value };
      delete updated.secondaryField;
      delete updated.secondaryDirection;
      onChange(updated);
    } else {
      onChange({
        ...value,
        secondaryField: field as SortField,
        secondaryDirection: value.secondaryDirection || 'asc',
      });
    }
  };

  const handleSecondaryDirectionChange = (direction: 'asc' | 'desc') => {
    onChange({ ...value, secondaryDirection: direction });
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* Primary Sort */}
      <Typography variant="subtitle2" component="span" sx={{ mb: -1 }}>
        Primary Sort
      </Typography>
      <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
        <FormControl size="small" sx={{ flex: 1 }}>
          {/* `labelId` only wires aria-labelledby on MUI's custom (non-native) Select; a
              `native` Select renders a real <select>, which needs the ordinary HTML
              label/id pairing instead (axe "select-name", WCAG 4.1.2). */}
          <InputLabel htmlFor="sort-field-select">Sort by</InputLabel>
          <Select
            id="sort-field-select"
            label="Sort by"
            value={value.field}
            onChange={(e) => handleFieldChange(e.target.value)}
            native
          >
            {SORT_FIELDS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </Select>
        </FormControl>
        <ToggleButtonGroup
          value={value.direction}
          exclusive
          onChange={(_, dir) => {
            if (dir) handleDirectionChange(dir as 'asc' | 'desc');
          }}
          size="small"
        >
          <ToggleButton value="asc">Asc</ToggleButton>
          <ToggleButton value="desc">Desc</ToggleButton>
        </ToggleButtonGroup>
      </Box>

      {/* Secondary Sort (hidden when primary is manual) */}
      {value.field !== 'manual' && (
        <>
          <Typography variant="subtitle2" component="span" sx={{ mb: -1 }}>
            Secondary Sort
          </Typography>
          <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
            <FormControl size="small" sx={{ flex: 1 }}>
              <InputLabel htmlFor="sort-secondary-select">Then by</InputLabel>
              <Select
                id="sort-secondary-select"
                label="Then by"
                value={value.secondaryField || 'none'}
                onChange={(e) => handleSecondaryFieldChange(e.target.value)}
                native
              >
                <option value="none">None</option>
                {SORT_FIELDS.filter((f) => f.value !== value.field && f.value !== 'manual').map(
                  (f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  )
                )}
              </Select>
            </FormControl>
            {value.secondaryField && (
              <ToggleButtonGroup
                value={value.secondaryDirection || 'asc'}
                exclusive
                onChange={(_, dir) => {
                  if (dir) handleSecondaryDirectionChange(dir as 'asc' | 'desc');
                }}
                size="small"
              >
                <ToggleButton value="asc">Asc</ToggleButton>
                <ToggleButton value="desc">Desc</ToggleButton>
              </ToggleButtonGroup>
            )}
          </Box>
        </>
      )}
    </Box>
  );
};

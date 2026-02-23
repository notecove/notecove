/**
 * FilterBuilder Component
 *
 * UI for configuring smart folder filter settings.
 * Basic sections: item types, text search, combine mode.
 * Additional sections (dates, folders, tags, tasks) added incrementally in Step 6.
 */

import React from 'react';
import {
  Box,
  Checkbox,
  FormControlLabel,
  FormGroup,
  FormLabel,
  Radio,
  RadioGroup,
  TextField,
  Typography,
} from '@mui/material';
import type { FilterConfig } from '@notecove/shared';

interface FilterBuilderProps {
  value: FilterConfig;
  onChange: (config: FilterConfig) => void;
  sdId: string;
}

export const FilterBuilder: React.FC<FilterBuilderProps> = ({ value, onChange }) => {
  const handleItemTypeToggle = (type: 'note' | 'task') => {
    const current = value.itemTypes;
    if (current.includes(type)) {
      // Don't allow unchecking the last type
      if (current.length <= 1) return;
      onChange({ ...value, itemTypes: current.filter((t) => t !== type) });
    } else {
      onChange({ ...value, itemTypes: [...current, type] });
    }
  };

  const handleTextSearchChange = (text: string) => {
    onChange({ ...value, textSearch: text || null });
  };

  const handleCombineModeChange = (mode: 'and' | 'or') => {
    onChange({ ...value, combineMode: mode });
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      {/* Item Types */}
      <Box>
        <FormLabel component="legend">
          <Typography variant="subtitle2">Item Types</Typography>
        </FormLabel>
        <FormGroup row>
          <FormControlLabel
            control={
              <Checkbox
                checked={value.itemTypes.includes('note')}
                onChange={() => handleItemTypeToggle('note')}
              />
            }
            label="Notes"
          />
          <FormControlLabel
            control={
              <Checkbox
                checked={value.itemTypes.includes('task')}
                onChange={() => handleItemTypeToggle('task')}
              />
            }
            label="Tasks"
          />
        </FormGroup>
      </Box>

      {/* Text Search */}
      <TextField
        label="Text search"
        value={value.textSearch || ''}
        onChange={(e) => handleTextSearchChange(e.target.value)}
        size="small"
        fullWidth
        placeholder="Search in title and content..."
      />

      {/* Combine Mode */}
      <Box>
        <FormLabel component="legend">
          <Typography variant="subtitle2">Combine Conditions</Typography>
        </FormLabel>
        <RadioGroup
          value={value.combineMode}
          onChange={(e) => handleCombineModeChange(e.target.value as 'and' | 'or')}
        >
          <FormControlLabel value="and" control={<Radio />} label="All conditions (AND)" />
          <FormControlLabel value="or" control={<Radio />} label="Any condition (OR)" />
        </RadioGroup>
      </Box>
    </Box>
  );
};

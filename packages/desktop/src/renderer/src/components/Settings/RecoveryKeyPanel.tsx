/**
 * Shows a freshly generated recovery key once, with a copy button and a "saved it" checkbox.
 */

import React, { useState } from 'react';
import {
  Alert,
  Box,
  Checkbox,
  FormControlLabel,
  IconButton,
  Tooltip,
  Typography,
} from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';

export interface RecoveryKeyPanelProps {
  recoveryKey: string;
  saved: boolean;
  onSavedChange: (saved: boolean) => void;
}

export const RecoveryKeyPanel: React.FC<RecoveryKeyPanelProps> = ({
  recoveryKey,
  saved,
  onSavedChange,
}) => {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const copyKey = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setCopyFailed(false);
      setCopied(true);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  };

  return (
    <>
      <Alert severity="warning" sx={{ mb: 2 }}>
        Save this recovery key somewhere safe. It is the only way back in if you forget the
        passphrase, and it will not be shown again.
      </Alert>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
        <Typography
          component="pre"
          sx={{
            fontFamily: 'monospace',
            userSelect: 'all',
            whiteSpace: 'pre-wrap',
            flex: 1,
            minWidth: 0,
            m: 0,
          }}
        >
          {recoveryKey.split('-').map((group, i, all) => (
            <React.Fragment key={i}>
              {group}
              {i < all.length - 1 && (
                <>
                  -<wbr />
                </>
              )}
            </React.Fragment>
          ))}
        </Typography>
        <Tooltip title={copied ? 'Copied' : 'Copy to clipboard'}>
          <IconButton
            aria-label="Copy recovery key"
            onClick={() => {
              void copyKey();
            }}
          >
            {copied ? <CheckIcon /> : <ContentCopyIcon />}
          </IconButton>
        </Tooltip>
      </Box>
      {copyFailed && (
        <Typography variant="caption" color="error" role="alert">
          Could not copy to the clipboard. Select the key and copy it manually.
        </Typography>
      )}
      {copied && (
        <Typography variant="caption" color="success.main" role="status">
          Copied to clipboard
        </Typography>
      )}
      <FormControlLabel
        sx={{ mt: 2 }}
        control={
          <Checkbox
            checked={saved}
            onChange={(e) => {
              onSavedChange(e.target.checked);
            }}
          />
        }
        label="I have saved the recovery key"
      />
    </>
  );
};

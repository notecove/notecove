import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Typography,
  Box,
} from '@mui/material';

export interface CLIAuthRequest {
  requestId: string;
  projectSlugPrefix: string;
  cwd: string;
}

interface CLIAuthDialogProps {
  request: CLIAuthRequest | null;
  onApprove: () => void;
  onDeny: () => void;
}

export function CLIAuthDialog({ request, onApprove, onDeny }: CLIAuthDialogProps) {
  if (!request) return null;

  return (
    <Dialog open onClose={onDeny}>
      <DialogTitle>CLI Access Request</DialogTitle>
      <DialogContent>
        <Typography>
          A CLI at the following location wants access to project{' '}
          <strong>{request.projectSlugPrefix}</strong>:
        </Typography>

        <Box
          sx={{
            my: 2,
            p: 2,
            bgcolor: 'action.hover',
            borderRadius: 1,
            fontFamily: 'monospace',
            fontSize: '0.875rem',
            color: 'text.primary',
          }}
        >
          {request.cwd}
        </Box>

        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            mt: 2,
          }}
        >
          Granting access will allow the CLI to create and manage tasks for this project.
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onDeny}>Deny</Button>
        <Button onClick={onApprove} variant="contained" color="primary">
          Allow
        </Button>
      </DialogActions>
    </Dialog>
  );
}

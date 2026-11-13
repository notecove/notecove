import { Dialog, DialogContent, DialogContentText, DialogActions, Button } from '@mui/material';
import { DialogHeader } from '../DialogHeader/DialogHeader';

export interface UnsavedCommentStateChangeDialogProps {
  open: boolean;
  onCancel: () => void;
  onChangeAnyway: () => void;
}

const titleId = 'unsaved-comment-state-change-dialog-title';

export function UnsavedCommentStateChangeDialog({
  open,
  onCancel,
  onChangeAnyway,
}: UnsavedCommentStateChangeDialogProps): React.JSX.Element {
  return (
    <Dialog open={open} onClose={onCancel} aria-labelledby={titleId}>
      <DialogHeader titleId={titleId} title="Unsaved Comment" />
      <DialogContent>
        <DialogContentText>
          You have an unsaved comment, reply, or edit. Changing the task&apos;s state won&apos;t
          discard it, but you may want to finish writing first.
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        {/* Cancel (the safe action) gets focus on open, so an accidental Enter can't change state */}
        <Button
          onClick={onCancel}
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
        >
          Cancel
        </Button>
        <Button onClick={onChangeAnyway}>Change State Anyway</Button>
      </DialogActions>
    </Dialog>
  );
}

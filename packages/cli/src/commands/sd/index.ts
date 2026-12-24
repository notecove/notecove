import { Command } from 'commander';
import { listCommand } from './list.js';
import { createCommand } from './create.js';
import { attachCommand } from './attach.js';
import { renameCommand } from './rename.js';
import { removeCommand } from './remove.js';
import { statusCommand } from './status.js';
import { unlockCommand } from './unlock.js';
import { lockCommand } from './lock.js';
import { unfreezeCommand } from './unfreeze.js';
import { autoLockCommand } from './auto-lock.js';
import { encryptCommand } from './convert.js';
import { decryptCommand } from './convert.js';
import { changePassphraseCommand } from './change-passphrase.js';
import { unlockModeCommand } from './unlock-mode.js';
import { changeLocalPasswordCommand } from './change-local-password.js';
import { removeSlotCommand } from './remove-slot.js';

export const sdCommand = new Command('sd')
  .description('Storage directory management commands')
  .addCommand(listCommand)
  .addCommand(createCommand)
  .addCommand(attachCommand)
  .addCommand(renameCommand)
  .addCommand(removeCommand)
  .addCommand(statusCommand)
  .addCommand(unlockCommand)
  .addCommand(lockCommand)
  .addCommand(unfreezeCommand)
  .addCommand(autoLockCommand)
  .addCommand(encryptCommand)
  .addCommand(decryptCommand)
  .addCommand(changePassphraseCommand)
  .addCommand(unlockModeCommand)
  .addCommand(changeLocalPasswordCommand)
  .addCommand(removeSlotCommand);

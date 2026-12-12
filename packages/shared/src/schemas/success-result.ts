import { z } from 'zod';

/**
 * Shared {success: boolean} shape reused by commands that only confirm a
 * mutation happened (sd remove, smart-folder update/delete, note comments
 * resolve/reopen, etc.) — avoids a one-off strict schema per command.
 */
export const SuccessResultSchema = z.strictObject({
  success: z.boolean(),
});

export type SuccessResult = z.infer<typeof SuccessResultSchema>;

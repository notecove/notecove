/**
 * Storage-directory schema family — `sd status`, `sd create`, `sd attach`,
 * `sd rename` (gh#123 Phase 12).
 *
 * `sd status` has two shapes depending on whether an SD ref is given: a
 * single-SD detail shape (SdEncryptionDetailsSchema) vs. a no-arg overview
 * (SdStatusOverviewSchema). `sd create` also has two shapes depending on
 * `--encrypted`: plain create and rename share SdBasicInfoSchema; encrypted
 * create additionally returns a recovery key and unlock mode. `sd attach`
 * returns SdAttachResultSchema: id/name/path plus an optional `mode`,
 * present only when the attached directory was encrypted (a plain attach
 * never has one). `mode` is optional rather than split into two schemas
 * like `sd create` because, unlike `--encrypted`, attach can't know ahead
 * of `--json-schema` time whether the target directory is encrypted —
 * that's only discovered after inspecting the path, which `--json-schema`
 * must do without any client call.
 */
import { z } from 'zod';

export const SdUnlockModeSchema = z.enum(['passwordless', 'password']);

export const SdKeySlotSchema = z.strictObject({
  slotId: z.string(),
  kind: z.enum(['passphrase', 'recovery']),
  createdAt: z.number(),
});

export const SdEncryptionDetailsSchema = z.strictObject({
  sdId: z.string(),
  name: z.string(),
  locked: z.boolean(),
  mode: SdUnlockModeSchema.nullable(),
  passwordlessAvailable: z.boolean(),
  slots: z.array(SdKeySlotSchema),
});

export const SdLockInfoSchema = z.strictObject({
  sdId: z.string(),
  name: z.string(),
  locked: z.boolean(),
  mode: SdUnlockModeSchema.nullable(),
});

export const MigratedSdInfoSchema = z.strictObject({
  sdId: z.string(),
  name: z.string(),
  targetSdId: z.string(),
  direction: z.enum(['encrypt', 'decrypt']),
});

export const SdStatusOverviewSchema = z.strictObject({
  encrypted: z.array(SdLockInfoSchema),
  frozen: z.array(MigratedSdInfoSchema),
});

export const SdBasicInfoSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  path: z.string(),
});

export const SdEncryptedCreateResultSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  recoveryKey: z.string().optional(),
  mode: SdUnlockModeSchema,
});

export const SdAttachResultSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  mode: SdUnlockModeSchema.optional(),
});

/**
 * `sd list` (gh#123 Phase 13 final-regression gap fill) — GET /cli/storage-dirs
 * returns `authorizedSds.map((sd) => ({id, name, path}))` verbatim, the same
 * shape as SdBasicInfoSchema, just as an array.
 */
export const SdListResultSchema = z.array(SdBasicInfoSchema);

export type SdEncryptionDetails = z.infer<typeof SdEncryptionDetailsSchema>;
export type SdStatusOverview = z.infer<typeof SdStatusOverviewSchema>;

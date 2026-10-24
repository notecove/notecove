/**
 * `notecove link --config <file>` schema + parsing (Phase I, multi-SD support).
 *
 * A config file lists multiple SD entries, each with its own root/sdId and its own
 * independent destination set — not a single flat destination list for one implicit SD,
 * since the real use case (per the Plan note's 2026-10-23 scope expansion) is multiple
 * SDs on one machine, each replicated to its own destinations, transports possibly mixed
 * (e.g. one SD -> local-fs to iCloud, another SD -> ssh to a backup host).
 *
 * Secret handling: there is deliberately no field for an inline secret value anywhere in
 * this schema. An encrypted SD entry names `secretEnvVar` — an env var NAME, resolved at
 * startup time by `resolveSdSecret`'s existing keystore/stdin/env/TTY chain (see
 * `SdSecretOptions.passphraseEnvVar`) — never a plaintext secret embedded in the file
 * itself. This is how multiple differently-encrypted SDs each get their own secret
 * supplied to the single shared `notecove link --config` process.
 */

import fs from 'node:fs';

export interface LinkConfigSshDestination {
  type: 'ssh';
  host: string;
  remoteRoot: string;
  remoteSdId: string | undefined;
  remoteDbPath: string | undefined;
}

export interface LinkConfigLocalDestination {
  type: 'local';
  path: string;
  dbPath: string | undefined;
}

export type LinkConfigDestination = LinkConfigSshDestination | LinkConfigLocalDestination;

export interface LinkConfigSdEntry {
  sdId: string;
  root: string;
  dbPath: string | undefined;
  secretEnvVar: string | undefined;
  destinations: LinkConfigDestination[];
}

export interface LinkConfigFile {
  sds: LinkConfigSdEntry[];
}

class LinkConfigError extends Error {}

function requireObject(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new LinkConfigError(`link --config: ${what} must be an object`);
  }
  return value as Record<string, unknown>;
}

function requireString(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new LinkConfigError(`link --config: ${what} is required and must be a non-empty string`);
  }
  return value;
}

function optionalString(value: unknown, what: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length === 0) {
    throw new LinkConfigError(`link --config: ${what}, if given, must be a non-empty string`);
  }
  return value;
}

function parseDestination(raw: unknown, context: string): LinkConfigDestination {
  const obj = requireObject(raw, context);
  const type = obj.type;
  if (type === 'ssh') {
    return {
      type: 'ssh',
      host: requireString(obj.host, `${context}.host`),
      remoteRoot: requireString(obj.remoteRoot, `${context}.remoteRoot`),
      remoteSdId: optionalString(obj.remoteSdId, `${context}.remoteSdId`),
      remoteDbPath: optionalString(obj.remoteDbPath, `${context}.remoteDbPath`),
    };
  }
  if (type === 'local') {
    return {
      type: 'local',
      path: requireString(obj.path, `${context}.path`),
      dbPath: optionalString(obj.dbPath, `${context}.dbPath`),
    };
  }
  throw new LinkConfigError(
    `link --config: ${context}.type must be "ssh" or "local" (got ${JSON.stringify(type)})`
  );
}

function parseSdEntry(raw: unknown, context: string): LinkConfigSdEntry {
  const obj = requireObject(raw, context);
  if ('secret' in obj || 'passphrase' in obj || 'recoveryKey' in obj) {
    throw new LinkConfigError(
      `link --config: ${context} must not contain an inline secret value — use ` +
        `"secretEnvVar" to name an env var instead`
    );
  }
  const sdId = requireString(obj.sdId, `${context}.sdId`);
  const root = requireString(obj.root, `${context}.root`);
  const dbPath = optionalString(obj.dbPath, `${context}.dbPath`);
  const secretEnvVar = optionalString(obj.secretEnvVar, `${context}.secretEnvVar`);

  if (!Array.isArray(obj.destinations) || obj.destinations.length === 0) {
    throw new LinkConfigError(`link --config: ${context}.destinations must be a non-empty array`);
  }
  const destinations = obj.destinations.map((d, i) =>
    parseDestination(d, `${context}.destinations[${i}]`)
  );

  return { sdId, root, dbPath, secretEnvVar, destinations };
}

/** Validates an already-`JSON.parse`d value. Pure/synchronous — no filesystem access. */
export function parseLinkConfig(raw: unknown): LinkConfigFile {
  const obj = requireObject(raw, 'config');
  if (!Array.isArray(obj.sds) || obj.sds.length === 0) {
    throw new LinkConfigError(
      'link --config: "sds" must be a non-empty array — at least one SD entry is required'
    );
  }

  const sds = obj.sds.map((entry, i) => parseSdEntry(entry, `sds[${i}]`));

  const seen = new Set<string>();
  for (const entry of sds) {
    if (seen.has(entry.sdId)) {
      throw new LinkConfigError(`link --config: duplicate sdId "${entry.sdId}" in config file`);
    }
    seen.add(entry.sdId);
  }

  return { sds };
}

/** Reads `filePath`, parses it as JSON, then validates it with {@link parseLinkConfig}. */
export function loadLinkConfigFile(filePath: string): LinkConfigFile {
  const text = fs.readFileSync(filePath, 'utf8');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new LinkConfigError(
      `link --config: ${filePath} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  return parseLinkConfig(raw);
}

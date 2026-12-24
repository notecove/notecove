/**
 * Shared types for CRDT storage managers
 *
 * These types were previously duplicated across 6 storage manager files.
 * All managers now import from this single source of truth.
 */

/** Options for log compression/decompression */
export interface LogCompressionOptions {
  /** Compress data using zstd. Used to compress old log files on rotation. */
  compress?: (data: Uint8Array) => Promise<Uint8Array>;
  /** Decompress data using zstd. Used to read compressed .crdtlog.zst files. */
  decompress?: (data: Uint8Array) => Promise<Uint8Array>;
}

/** Vector clock format stored in DB */
export interface VectorClock {
  [instanceId: string]: {
    sequence: number;
    offset: number;
    file: string;
  };
}

/** Result of saving an update to a log file */
export interface SaveUpdateResult {
  sequence: number;
  offset: number;
  file: string;
}

/** Common paths needed for CRDT storage operations */
export interface CRDTLogPaths {
  logs: string;
  snapshots: string;
}

/**
 * Storage Inspector Data Types
 *
 * Extracted from electron.d.ts for reuse across APIs.
 */

/**
 * Storage file type
 */
export type StorageFileType =
  'crdtlog' | 'snapshot' | 'activity' | 'profile' | 'image' | 'identity' | 'directory' | 'unknown';

/**
 * Storage directory child
 */
export interface StorageChild {
  name: string;
  path: string;
  type: StorageFileType;
  size?: number;
  modified?: Date;
  children?: StorageChild[];
  /** Inside a locked encrypted SD; `size` is the on-disk size */
  locked?: boolean;
}

/**
 * Storage directory contents
 */
export interface StorageContents {
  root: string;
  children: StorageChild[];
  error?: string;
}

/**
 * NCE1 encryption layer of a file in an encrypted SD
 */
export interface FileEncryptionInfo {
  locked: boolean;
  version: number;
  keyId: string;
  physicalSize: number;
  logicalSize: number;
  frameCount: number;
  torn: boolean;
}

/**
 * File info result
 */
export interface FileInfoResult {
  path: string;
  type: StorageFileType;
  size: number;
  modified: Date;
  data: Uint8Array;
  error?: string;
  encryption?: FileEncryptionInfo;
}

/**
 * Parse field type
 */
export type ParseFieldType =
  | 'magic'
  | 'version'
  | 'timestamp'
  | 'sequence'
  | 'length'
  | 'data'
  | 'error'
  | 'vectorClock'
  | 'status';

/**
 * Parse field
 */
export interface ParseField {
  name: string;
  value: string | number;
  startOffset: number;
  endOffset: number;
  type: ParseFieldType;
  error?: string;
}

/**
 * CRDT log record
 */
export interface CRDTLogRecord {
  index: number;
  timestamp: number;
  sequence: number;
  dataSize: number;
  startOffset: number;
  endOffset: number;
  dataStartOffset: number;
  fields: ParseField[];
}

/**
 * CRDT log parse result
 */
export interface CRDTLogParseResult {
  fields: ParseField[];
  records: CRDTLogRecord[];
  error?: string;
}

/**
 * Vector clock entry
 */
export interface VectorClockEntry {
  instanceId: string;
  sequence: number;
  offset: number;
  filename: string;
  startOffset: number;
  endOffset: number;
  fields: ParseField[];
}

/**
 * Snapshot parse result
 */
export interface SnapshotParseResult {
  fields: ParseField[];
  vectorClockEntries: VectorClockEntry[];
  documentStateOffset: number;
  documentStateSize: number;
  complete: boolean;
  error?: string;
}

/**
 * File parse result
 */
export interface FileParseResult {
  type: StorageFileType;
  crdtLog?: CRDTLogParseResult;
  snapshot?: SnapshotParseResult;
  error?: string;
}

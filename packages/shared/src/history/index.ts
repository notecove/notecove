/**
 * Note History Module
 *
 * Provides functionality to view and navigate note edit history:
 * - Timeline building (group updates into sessions)
 * - State reconstruction (rebuild document at any point in time)
 */

export {
  TimelineBuilder,
  type ActivitySession,
  type HistoryUpdate,
  type SessionConfig,
  type ParallelBranch,
  type BranchGroup,
  type SubBatch,
  DEFAULT_SESSION_CONFIG,
} from './timeline-builder.js';

export {
  reconstructAt,
  extractTextContent,
  type ReconstructionPoint,
  type Keyframe,
} from './state-reconstructor.js';

export { computeTextDiff, type DiffHunk, type DiffResult } from './diff.js';

/**
 * Configuration for Notecove CLI stored in .notecove file
 */
export interface NotecoveConfig {
  /** Profile ID to connect to */
  profileId: string;
  /** Project slug prefix for task IDs (e.g., "PROJ" for PROJ-123) */
  projectSlugPrefix: string;
  /** Shared secret for authentication */
  sharedSecret: string;
  /** Optional instance ID override (useful for multiple instances) */
  instanceId?: string;
}

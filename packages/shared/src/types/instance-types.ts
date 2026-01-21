/**
 * Information about a running Notecove instance.
 * This is stored in the instance registry to allow CLI and other tools
 * to discover and communicate with running instances.
 */
export interface RunningInstanceInfo {
  /** Unique ID for this running instance */
  instanceId: string;
  /** Profile ID this instance is running */
  profileId: string;
  /** Human-readable profile name */
  profileName: string;
  /** Process ID for stale detection */
  pid: number;
  /** Unix socket path or named pipe for IPC communication */
  socketPath: string;
  /** Timestamp when instance started (milliseconds since epoch) */
  startedAt: number;
  /** App version */
  version: string;
}

/**
 * Registration data for an instance, including the file path.
 */
export interface InstanceRegistration {
  filePath: string;
  info: RunningInstanceInfo;
}

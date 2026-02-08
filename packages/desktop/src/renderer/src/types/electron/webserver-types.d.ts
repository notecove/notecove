/**
 * WebServer Data Types
 *
 * Extracted from electron.d.ts for reuse across APIs.
 */

/**
 * Web server status
 */
export interface WebServerStatus {
  running: boolean;
  port: number | null;
  url: string | null;
  token: string | null;
  connectedClients: number;
  localhostOnly: boolean;
  tlsMode: 'off' | 'self-signed' | 'custom';
  tlsEnabled: boolean;
}

/**
 * Web server settings
 */
export interface WebServerSettings {
  port: number;
  localhostOnly: boolean;
  tlsMode: 'off' | 'self-signed' | 'custom';
  customCertPath?: string;
  customKeyPath?: string;
}

/**
 * Connected client info
 */
export interface ConnectedClient {
  id: string;
  ip: string;
  userAgent: string;
  connectedAt: number;
}

/**
 * Certificate info
 */
export interface CertificateInfo {
  commonName: string;
  validFrom: string;
  validTo: string;
  isSelfSigned: boolean;
  fingerprint: string;
  path: string;
}

/**
 * Telemetry settings
 */
export interface TelemetrySettings {
  consoleMetricsEnabled: boolean;
  remoteMetricsEnabled: boolean;
  datadogApiKey?: string;
}

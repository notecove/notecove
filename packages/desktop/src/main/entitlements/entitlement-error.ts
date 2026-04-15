/**
 * EntitlementError
 *
 * Thrown when an IPC handler is invoked for a feature the current license
 * does not grant. The renderer can catch this and distinguish it from other
 * errors to show an appropriate "upgrade required" message.
 */
export class EntitlementError extends Error {
  readonly feature: string;

  constructor(feature: string) {
    super(`Not entitled to feature: ${feature}`);
    this.name = 'EntitlementError';
    this.feature = feature;
  }
}

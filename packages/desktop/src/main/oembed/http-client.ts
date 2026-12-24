/**
 * Headless-safe stand-in for Electron's `net` module.
 *
 * Electron's `net.request`/`net.isOnline` don't exist at all under
 * `ELECTRON_RUN_AS_NODE=1` in a packaged build (no node_modules/electron there) — unlike the
 * lazy-require fix used elsewhere in the main process, that failure can't be deferred away,
 * because oEmbed/favicon/metadata fetching is genuinely exercised by the headless daemon
 * (see daemon-main.ts wiring OEmbedService into the CLI server), not GUI-only dead code.
 *
 * Node's http/https request already expose the same event shape Electron's net mirrors
 * (`on('response')` with a response that has `statusCode`/`headers` and its own
 * `on('data'|'end'|'error')`, plus `setHeader`/`abort`/`end` on the request itself), so this
 * just picks http vs https by URL scheme and otherwise gets out of the way.
 */

import { request as httpRequest, type ClientRequest } from 'http';
import { request as httpsRequest } from 'https';
import { networkInterfaces } from 'os';

export function request(options: { url: string; method: string }): ClientRequest {
  const isHttps = new URL(options.url).protocol === 'https:';
  const requestFn = isHttps ? httpsRequest : httpRequest;
  return requestFn(options.url, { method: options.method });
}

/**
 * Best-effort connectivity check: true if any non-loopback network interface is up.
 * Same caveat as Electron's net.isOnline() (also a local-link heuristic, not a real
 * reachability test) — the actual request below is what catches a truly dead connection.
 */
export function isOnline(): boolean {
  const interfaces = networkInterfaces();
  return Object.values(interfaces).some((addrs) => (addrs ?? []).some((addr) => !addr.internal));
}

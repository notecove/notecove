/**
 * iOS Editor Swift Bridge
 *
 * Communication layer between the TipTap editor and Swift/WKWebView.
 * Uses webkit.messageHandlers for JS → Swift communication.
 */

// Extend Window interface for webkit message handlers
declare global {
  interface Window {
    webkit?: {
      messageHandlers?: {
        noteCove?: {
          postMessage: (message: unknown) => void;
        };
      };
    };
  }
}

/**
 * Send a message to Swift
 */
export function postToSwift(action: string, data: Record<string, unknown> = {}): void {
  window.webkit?.messageHandlers?.noteCove?.postMessage({ action, ...data });
}

/**
 * Promise-based Swift request system
 * Maps request IDs to their resolve/reject functions
 */
const pendingSwiftRequests = new Map<
  string,
  {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  }
>();

let swiftRequestId = 0;

/**
 * Make a request to Swift and return a promise that resolves with the response
 */
export function swiftRequest<T>(action: string, params: Record<string, unknown>): Promise<T> {
  const requestId = `req_${++swiftRequestId}`;
  return new Promise((resolve, reject) => {
    pendingSwiftRequests.set(requestId, {
      resolve: resolve as (value: unknown) => void,
      reject,
    });
    postToSwift(action, { ...params, requestId });

    // Timeout after 5 seconds
    setTimeout(() => {
      if (pendingSwiftRequests.has(requestId)) {
        pendingSwiftRequests.delete(requestId);
        reject(new Error(`Swift request ${action} timed out`));
      }
    }, 5000);
  });
}

/**
 * Resolve a pending Swift request (called from Swift via NoteCoveEditor)
 */
export function resolveSwiftRequest(requestId: string, result: unknown): void {
  const pending = pendingSwiftRequests.get(requestId);
  if (pending) {
    pendingSwiftRequests.delete(requestId);
    pending.resolve(result);
  }
}

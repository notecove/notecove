/**
 * Logging and error handling
 */

export * from './types.js';
export { ConsoleLogger } from './console-logger.js';
export {
  SimpleErrorHandlerRegistry,
  getGlobalErrorRegistry,
  setGlobalErrorRegistry,
  registerErrorHandler,
  unregisterErrorHandler,
  handleError,
  withErrorHandling,
} from './error-handler.js';

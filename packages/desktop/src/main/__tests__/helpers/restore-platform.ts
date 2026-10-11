/**
 * Side-effect module: undoes `./pretend-darwin`, restoring the real `process.platform`.
 */
const stashed = (globalThis as { __realPlatformDescriptor?: PropertyDescriptor })
  .__realPlatformDescriptor;

if (stashed) {
  Object.defineProperty(process, 'platform', stashed);
}

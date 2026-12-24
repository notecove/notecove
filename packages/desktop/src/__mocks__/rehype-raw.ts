/**
 * Mock for rehype-raw (ESM package — not compatible with Jest CJS transform)
 *
 * Returns a no-op rehype plugin. In tests, ReactMarkdown is also mocked,
 * so this plugin is never actually invoked.
 */
const rehypeRaw = (): void => {
  // no-op
};

export default rehypeRaw;

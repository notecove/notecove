// chalk is ESM-only, which Jest's CJS mode cannot load. Colours are irrelevant in tests, so every
// style is a pass-through (used by tests that import the notecove CLI sources).
const style: unknown = new Proxy(function () {}, {
  get: (_target, key) => (key === '__esModule' ? true : style),
  apply: (_target, _this, args: unknown[]) => String(args[0]),
});

export default style;

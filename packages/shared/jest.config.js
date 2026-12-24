/** @type {import('jest').Config} */
export default {
  preset: 'ts-jest/presets/default-esm',
  testEnvironment: 'node',
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        useESM: true,
        tsconfig: { ignoreDeprecations: '6.0' },
      },
    ],
    '^.+\\.js$': [
      'ts-jest',
      {
        useESM: true,
        tsconfig: { ignoreDeprecations: '6.0' },
      },
    ],
  },
  transformIgnorePatterns: ['node_modules/(?!(\\.pnpm|uuid|marked|fractional-indexing)/)'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/', '\\.e2e\\.test\\.ts$'],
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.d.ts',
    '!src/**/__tests__/**',
    '!src/**/index.ts',
    '!src/__manual__/**',
    '!src/ios-editor/**', // Runs in WKWebView, not testable in Node.js
    '!src/ios-bridge/**', // Runs in JavaScriptCore on iOS, not testable in Node.js
    '!src/extensions/ios-collapse-decorations.ts', // Runs in WKWebView, not testable in Node.js
    '!src/extensions/ios-collapsible-heading.ts', // Runs in WKWebView, not testable in Node.js
    '!src/editor/extensions/**', // Browser-only TipTap extensions, not testable in Node.js
    '!src/emojis/scripts/**', // Build-time data generation scripts, not runtime code
  ],
  coverageThreshold: {
    global: {
      statements: 70,
      branches: 59,
      functions: 72,
      lines: 70,
    },
    // Per-file floors for core sync modules. Baselines measured 2026-04-21.
    // Set ~3 points below baseline to prevent erosion without failing on minor fluctuations.
    './src/storage/activity-sync.ts': {
      statements: 73,
      branches: 65,
      functions: 76,
      lines: 75,
    },
    './src/storage/deletion-sync.ts': {
      statements: 88,
      branches: 78,
      functions: 97,
      lines: 91,
    },
    './src/storage/activity-logger.ts': {
      statements: 94,
      branches: 83,
      functions: 97,
      lines: 96,
    },
    './src/storage/binary-format.ts': {
      statements: 96,
      branches: 89,
      functions: 97,
      lines: 96,
    },
    // Encryption at rest. Baselines measured 2026-10-12 (crypto tests only), ~3 points below.
    './src/crypto/nce1.ts': {
      statements: 96,
      branches: 92,
      functions: 96,
      lines: 96,
    },
    './src/crypto/encrypting-fs-adapter.ts': {
      statements: 89,
      branches: 78,
      functions: 96,
      lines: 93,
    },
    './src/crypto/sd-key-material.ts': {
      statements: 86,
      branches: 73,
      functions: 95,
      lines: 94,
    },
    './src/crypto/sd-key-registry.ts': {
      statements: 94,
      branches: 78,
      functions: 91,
      lines: 96,
    },
    './src/crypto/sd-plaintext-scan.ts': {
      statements: 96,
      branches: 94,
      functions: 96,
      lines: 96,
    },
    './src/crypto/sd-transcoder.ts': {
      statements: 94,
      branches: 87,
      functions: 96,
      lines: 95,
    },
  },
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
};

/** @type {import('jest').Config} */
export default {
  preset: 'ts-jest/presets/default-esm',
  testEnvironment: 'node',
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      {
        useESM: true,
      },
    ],
  },
  transformIgnorePatterns: ['node_modules/(?!(uuid|marked)/)'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/', '\\.e2e\\.test\\.ts$'],
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.d.ts',
    '!src/**/__tests__/**',
    '!src/**/index.ts',
    '!src/__manual__/**',
    '!src/ios-editor.ts', // Runs in WKWebView, not testable in Node.js
    '!src/ios-editor/**', // Runs in WKWebView, not testable in Node.js
    '!src/ios-bridge.ts', // Runs in JavaScriptCore on iOS, not testable in Node.js
    '!src/ios-bridge/**', // Modular version, also runs in JavaScriptCore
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
  },
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
};

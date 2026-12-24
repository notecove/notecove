/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'jsdom',
  roots: ['<rootDir>/src', '<rootDir>/e2e/utils'],
  testMatch: ['**/__tests__/**/*.test.ts', '**/__tests__/**/*.test.tsx'],
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/**/*.d.ts', '!src/**/__tests__/**'],
  coverageThreshold: {
    global: {
      statements: 26,
      branches: 18,
      functions: 21,
      lines: 27,
    },
  },
  // Full-suite runs execute many workers in parallel; the 5s default flakes under that load
  testTimeout: 30000,
  passWithNoTests: true,
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  moduleNameMapper: {
    // Handle .js extensions in TypeScript imports (ESM compatibility)
    '^(\\.{1,2}/.*)\\.js$': '$1',
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@shared/(.*)$': '<rootDir>/../shared/src/$1',
    '^@notecove/shared/constants/paths$': '<rootDir>/../shared/src/constants/paths.ts',
    '^@notecove/shared/types/instance-types$': '<rootDir>/../shared/src/types/instance-types.ts',
    '^@notecove/shared/history$': '<rootDir>/../shared/src/history/index.ts',
    '^@notecove/shared/extensions/heading-id-plugin$':
      '<rootDir>/../shared/src/extensions/heading-id-plugin.ts',
    '^@notecove/shared/schemas$': '<rootDir>/../shared/src/schemas/index.ts',
    '^@notecove/shared/src/(.*)$': '<rootDir>/../shared/src/$1',
    '^@notecove/shared$': '<rootDir>/../shared/dist/cjs/index.js',
    // @notecove/cli's ./lib subpath ships ESM-only compiled JS (no dual cjs/esm build like
    // @notecove/shared), which Jest's CJS module loader can't parse. Resolve straight to the
    // TypeScript source instead — ts-jest already transforms it like any other project file.
    '^@notecove/cli/lib$': '<rootDir>/../cli/src/lib-api.ts',
    '^@huggingface/transformers$': '<rootDir>/src/__mocks__/@huggingface/transformers.ts',
    '^@minoru/react-dnd-treeview$': '<rootDir>/src/__mocks__/@minoru/react-dnd-treeview.tsx',
    '^react-dnd$': '<rootDir>/src/__mocks__/react-dnd.tsx',
    '^react-dnd-html5-backend$': '<rootDir>/src/__mocks__/react-dnd-html5-backend.tsx',
    '^uuid$': '<rootDir>/src/__mocks__/uuid.ts',
    '^lowlight$': '<rootDir>/src/__mocks__/lowlight.ts',
    '^@tiptap/extension-code-block-lowlight$':
      '<rootDir>/src/__mocks__/@tiptap/extension-code-block-lowlight.ts',
    '^@floating-ui/dom$': '<rootDir>/src/__mocks__/@floating-ui/dom.ts',
    '^fractional-indexing$': '<rootDir>/src/__mocks__/fractional-indexing.ts',
    // Raw CSS imports (e.g. katex/dist/katex.min.css in Mathematics.ts) aren't valid JS;
    // Jest has no bundler to handle them, so map all CSS imports to an empty stub.
    '\\.css$': '<rootDir>/src/__mocks__/empty.css',
    '^react-pdf$': '<rootDir>/src/__mocks__/react-pdf.tsx',
    // Mock CSS imports from react-pdf
    '^react-pdf/dist/Page/AnnotationLayer\\.css$': '<rootDir>/src/__mocks__/empty.css',
    '^react-pdf/dist/Page/TextLayer\\.css$': '<rootDir>/src/__mocks__/empty.css',
    '^react-markdown$': '<rootDir>/src/__mocks__/react-markdown.tsx',
    '^remark-gfm$': '<rootDir>/src/__mocks__/remark-gfm.ts',
    '^rehype-raw$': '<rootDir>/src/__mocks__/rehype-raw.ts',
    // Mock Vite ?url asset imports (not supported in Jest)
    '^pdfjs-dist/build/pdf\\.worker\\.min\\.mjs\\?url$':
      '<rootDir>/src/__mocks__/pdf-worker-url.ts',
    // Mock Vite HMR cleanup (uses import.meta.hot which Jest can't parse)
    '.*/hmr-cleanup$': '<rootDir>/src/__mocks__/empty-module.ts',
    // Mock generated changelogs.json (generated at build time, not in source control)
    '.*changelogs\\.json$': '<rootDir>/src/__mocks__/changelogs.json',
    // Mock chokidar (its readdirp dep fails in Jest's jsdom environment)
    '^chokidar$': '<rootDir>/src/__mocks__/chokidar.ts',
    // chalk is ESM-only; tests that import the notecove CLI sources get a pass-through
    '^chalk$': '<rootDir>/src/__mocks__/chalk.ts',
    // Mock jose (ESM-only JWT library, incompatible with Jest CJS mode)
    '^jose$': '<rootDir>/src/__mocks__/jose.ts',
    // Mock pdfjs-dist legacy build (ESM module using import.meta, incompatible with Jest/CJS)
    // Tests that need real PDF extraction behavior override this mock with jest.mock()
    '^pdfjs-dist/legacy/build/pdf\\.mjs$': '<rootDir>/src/__mocks__/pdfjs-dist-legacy.ts',
  },
  transformIgnorePatterns: [
    '/node_modules/(?!(@minoru/react-dnd-treeview|react-dnd|dnd-core|@react-dnd|uuid|diff|commander|\\.pnpm/commander@))',
  ],
  // commander is ESM-only; the notecove CLI integration tests need the real parser
  transform: {
    '^.+\\.tsx?$': 'ts-jest',
    // Separators are [\\/] because, unlike transformIgnorePatterns, Jest doesn't normalize
    // slashes in transform keys, so a plain '/' never matches on Windows.
    '^.+[\\\\/]node_modules[\\\\/]\\.pnpm[\\\\/]commander@[^\\\\/]+[\\\\/].+\\.js$': [
      'ts-jest',
      { tsconfig: { allowJs: true, ignoreDeprecations: '6.0' } },
    ],
  },
};

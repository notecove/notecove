/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/**/*.d.ts', '!src/**/__tests__/**'],
  setupFilesAfterEnv: ['<rootDir>/src/test-setup.ts'],
  moduleNameMapper: {
    '^@notecove/shared$': '<rootDir>/../shared/dist/cjs/index.js',
    // Stub jose (ESM-only) so CJS Jest can load @notecove/shared CJS dist
    '^jose$': '<rootDir>/src/__mocks__/jose.ts',
    '^@notecove/shared/constants/paths$': '<rootDir>/../shared/src/constants/paths.ts',
    '^@notecove/shared/constants/instance-registry$': '<rootDir>/../shared/src/constants/instance-registry.ts',
    '^@notecove/shared/types/instance-types$': '<rootDir>/../shared/src/types/instance-types.ts',
    // Handle .js extensions in TypeScript imports for Jest
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transformIgnorePatterns: ['node_modules/(?!(\\.pnpm|chalk|fractional-indexing)/)'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { useESM: true }],
    '^.+\\.js$': ['ts-jest', { useESM: true }],
  },
};

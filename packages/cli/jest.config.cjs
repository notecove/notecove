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
    '^@notecove/shared/constants/paths$': '<rootDir>/../shared/src/constants/paths.ts',
    '^@notecove/shared/constants/instance-registry$':
      '<rootDir>/../shared/src/constants/instance-registry.ts',
    '^@notecove/shared/types/instance-types$': '<rootDir>/../shared/src/types/instance-types.ts',
    '^@notecove/shared/schemas$': '<rootDir>/../shared/src/schemas/index.ts',
    // Mock @hono/node-server — optional peer dep of @modelcontextprotocol/sdk not installed locally
    '^@hono/node-server$': '<rootDir>/src/__mocks__/@hono/node-server.js',
    // Handle .js extensions in TypeScript imports for Jest
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transformIgnorePatterns: ['node_modules/(?!(\\.pnpm|chalk|fractional-indexing|commander)/)'],
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { useESM: true, tsconfig: { ignoreDeprecations: '6.0' } }],
    '^.+\\.js$': ['ts-jest', { useESM: true, tsconfig: { ignoreDeprecations: '6.0' } }],
  },
};

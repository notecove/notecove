/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/**/*.d.ts', '!src/**/__tests__/**'],
  moduleNameMapper: {
    '^@notecove/shared$': '<rootDir>/../shared/dist/cjs/index.js',
    '^@notecove/shared/constants/paths$': '<rootDir>/../shared/src/constants/paths.ts',
    '^@notecove/shared/constants/instance-registry$': '<rootDir>/../shared/src/constants/instance-registry.ts',
    '^@notecove/shared/types/instance-types$': '<rootDir>/../shared/src/types/instance-types.ts',
  },
  transformIgnorePatterns: ['node_modules/(?!(chalk)/)'],
};

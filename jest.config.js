// jest.config.js
/** @type {import('jest').Config} */
export default {
  testMatch: ['<rootDir>/src/**/*.test.ts', '<rootDir>/src/**/*.spec.ts'],
  
  preset: 'ts-jest/presets/default-esm',
  extensionsToTreatAsEsm: ['.ts'],
  
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  
  testEnvironment: 'node',
  
  transformIgnorePatterns: ['node_modules/(?!(some-esm-package)/)'],

  cache: true,
};
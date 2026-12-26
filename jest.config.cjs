// Modified from the Pega DX Component Builder template; see NOTICE.md.
const packagesToTranspile = [
  '@pega/cosmos-react-condition-builder',
  '@pega/cosmos-react-core',
  '@pega/cosmos-react-social',
  '@pega/cosmos-react-rte',
  '@pega/cosmos-react-work',
  'shortcuts',
  'preact',
];
const packagesToTranspileStr = packagesToTranspile.map((p) => `${p}`).join('|');

module.exports = {
  verbose: true,
  // preset: 'ts-jest/presets/default-esm',
  preset: 'ts-jest',
  extensionsToTreatAsEsm: ['.ts', '.tsx'],
  moduleFileExtensions: ['js', 'jsx', 'ts', 'tsx'],
  transform: {
    '^.+\\.(js|jsx|ts|tsx)?$': ['ts-jest', { useESM: true }],
  },
  moduleNameMapper: {
    shortcuts: '<rootDir>/node_modules/shortcuts/dist/index.js',
  },
  moduleDirectories: ['node_modules', 'src'],
  collectCoverage: true,
  testPathIgnorePatterns: ['./dist'],
  transformIgnorePatterns: [],
  modulePathIgnorePatterns: [],
  coveragePathIgnorePatterns: [],
  setupFiles: ['./setupFiles.ts'],
  setupFilesAfterEnv: ['./setupTests.ts'],
  collectCoverageFrom: ['./src/components/**/*.{ts,tsx}', '!**/*.(test|stories).{ts,tsx}', '!**/mock.ts'],
  // Full voice and chat conversations can pass the default 5 seconds on a busy machine.
  testTimeout: 20000,
  coverageThreshold: {
    global: {
      statements: 79,
      branches: 74,
      functions: 81,
      lines: 80,
    },
  },
  testEnvironment: 'jsdom',
  transformIgnorePatterns: [`node_modules/(?!(${packagesToTranspileStr}))`],
};

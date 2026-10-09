const expoConfig = require('eslint-config-expo/flat');

module.exports = [
  ...expoConfig,
  {
    // Build output, generated files and the service worker (which runs in a worker scope).
    ignores: [
      'dist/*',
      'dist-e2e/*',
      'dist-android/*',
      '.expo/*',
      '.wrangler/*',
      'node_modules/*',
      'coverage/*',
      'test-results/*',
      'playwright-report/*',
      'public/*',
    ],
  },
  {
    // Node scripts.
    files: ['scripts/**/*.js'],
    languageOptions: {
      globals: {
        __dirname: 'readonly',
        Buffer: 'readonly',
        process: 'readonly',
        console: 'readonly',
        require: 'readonly',
      },
    },
  },
];

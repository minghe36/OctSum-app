import reactAppConfig from '../../packages/config/eslint/react-app.js'
export default [
  ...reactAppConfig,
  {
    files: ['src/**/*.{js,jsx}', 'test/**/*.js', 'scripts/**/*.js'],
    languageOptions: {
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: {
        chrome: 'readonly',
        document: 'readonly',
        navigator: 'readonly',
        location: 'readonly',
        matchMedia: 'readonly',
        crypto: 'readonly',
        URL: 'readonly',
        Blob: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
      },
    },
  },
]

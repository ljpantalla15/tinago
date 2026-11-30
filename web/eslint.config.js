import js from '@eslint/js';
import globals from 'globals';

// Rules kept small on purpose. The one that matters: icons come only from
// src/lib/icons.js (BUILD_PLAN.md 5.10).
const lucideBan = {
  'no-restricted-imports': ['error', {
    paths: [{
      name: 'lucide-react',
      message: 'Import icons from src/lib/icons.js (BUILD_PLAN.md 5.10). Add the meaning to the icon map first.',
    }],
  }],
};

export default [
  { ignores: ['dist/**', 'node_modules/**', 'playwright-report/**', 'test-results/**'] },
  js.configs.recommended,
  // Legacy comments say `eslint-disable react-hooks/exhaustive-deps`. Define the rule as a no-op
  // so ESLint accepts them without adding a plugin that section 3 of the plan does not list.
  {
    plugins: { 'react-hooks': { rules: { 'exhaustive-deps': { meta: { schema: [] }, create: () => ({}) } } } },
  },
  {
    files: ['src/**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser },
    },
    rules: {
      ...lucideBan,
      // Capitalised names are JSX components, which core ESLint cannot see as "used".
      'no-unused-vars': ['warn', { varsIgnorePattern: '^[A-Z_]', argsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },
  {
    files: ['src/**/*.test.{js,jsx}', 'e2e/**/*.js', '*.config.js'],
    languageOptions: { globals: { ...globals.node } },
  },
  // Legacy v1 screens that still import lucide-react directly. Delete each entry when
  // the screen is rebuilt on src/lib/icons.js (cards T07 to T13). Do not add new entries.
  {
    files: [
    'src/components/Alert.jsx',
    'src/components/Button.jsx',
    'src/components/Card.jsx',
    'src/components/ChangePasswordDialog.jsx',
    'src/components/Form.jsx',
    'src/components/Layout.jsx',
    'src/components/Modal.jsx',
    'src/components/Pagination.jsx',
    'src/components/Toast.jsx',
    'src/pages/HomePage.jsx',
    'src/pages/HouseholdFormPage.jsx',
    'src/pages/MasterlistsPage.jsx',
    'src/pages/ResidentsPage.jsx',
    'src/pages/UsersPage.jsx',
    ],
    rules: { 'no-restricted-imports': 'off' },
  },
  // The only file allowed to import lucide-react.
  { files: ['src/lib/icons.js'], rules: { 'no-restricted-imports': 'off' } },
];

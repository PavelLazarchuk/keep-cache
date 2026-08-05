import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

const domGlobals = [
    'document',
    'window',
    'self',
    'navigator',
    'location',
    'localStorage',
    'sessionStorage',
    'fetch',
    'performance',
    'requestAnimationFrame',
];

export default tseslint.config(
    { ignores: ['dist/', 'coverage/', 'node_modules/'] },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        files: ['src/**/*.ts'],
        rules: {
            'no-restricted-globals': ['error', ...domGlobals],
        },
    },
    {
        files: ['test/**/*.ts'],
        rules: {
            '@typescript-eslint/no-explicit-any': 'off',
            '@typescript-eslint/no-non-null-assertion': 'off',
        },
    },
    {
        files: ['scripts/**/*.mjs'],
        languageOptions: {
            globals: {
                console: 'readonly',
                URL: 'readonly',
            },
        },
    },
    prettier
);

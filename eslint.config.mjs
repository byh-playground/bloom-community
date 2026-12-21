import js from '@eslint/js';
import globals from 'globals';
import html from 'eslint-plugin-html';

export default [
    {
        ignores: [
            '**/node_modules/**',
            '**/dist/**',
            '**/build/**',
            '**/vendor/**',
            '**/third_party/**',
            '**/*.min.js',
            '**/*.generated.js',
            '**/*.gen.js',
            '**/assets/atlases/**',
            '**/assets/generated/**',
        ],
    },
    {
        files: ['**/*.{js,mjs}', '**/*.{html,htm}'],
        rules: js.configs.recommended.rules,
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
        },
    },
    {
        files: ['**/*.{html,htm}'],
        plugins: { html },
        languageOptions: { globals: globals.browser },
    },
    {
        files: ['src/**/*.{js,mjs}'],
        ignores: ['src/simulation/**', 'src/**/*.worker.{js,mjs}'],
        languageOptions: { globals: globals.browser },
    },
    {
        files: ['src/simulation/**/*.{js,mjs}', 'src/**/*.worker.{js,mjs}'],
        languageOptions: { globals: globals.worker },
    },
    {
        files: ['eslint.config.mjs', '{tools,scripts,qa,tests,server}/**/*.{js,mjs}'],
        languageOptions: {
            globals: globals.nodeBuiltin,
        },
    },
    {
        files: ['**/*.cjs'],
        rules: js.configs.recommended.rules,
        languageOptions: {
            sourceType: 'commonjs',
            globals: globals.node,
        },
    },
];

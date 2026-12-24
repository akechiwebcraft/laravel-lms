// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

/**
 * Lint rules that encode the project's non-negotiables (CLAUDE.md).
 * Style is Prettier's job; these rules are about correctness and architecture.
 */
export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/.next/**',
      '**/node_modules/**',
      '**/coverage/**',
      // Build-tool config files: outside every tsconfig `include`, so the
      // type-aware parser cannot resolve them. They contain no application logic.
      '**/*.config.mjs',
      '**/*.config.js',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,

  {
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // `any` erases the type system exactly where a mistake is expensive.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'warn',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],

      // Swallowed errors are how a system loses the ability to tell you it is broken.
      'no-empty': ['error', { allowEmptyCatch: false }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },

  // Cloud SDKs belong behind an adapter, never inside a feature module.
  // See docs/08-INFRA-DEVOPS.md §10 — failover must be an env change, not a rewrite.
  {
    files: ['apps/api/src/modules/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@azure/*', 'aws-sdk', '@aws-sdk/*', 'openai', '@anthropic-ai/*', 'razorpay', 'stripe'],
              message:
                'Provider SDKs may only be imported inside apps/api/src/infrastructure/. Use the adapter interface.',
            },
          ],
        },
      ],
    },
  },

  // Domain logic stays free of persistence so it is unit-testable and extractable.
  {
    files: ['apps/api/src/modules/**/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@prisma/client', '**/prisma.service', '**/data/*'],
              message: 'domain/ must not import persistence. Depend on a repository interface instead.',
            },
          ],
        },
      ],
    },
  },

  // Scripts and seeds are CLI tools; console output is their interface.
  {
    files: ['**/scripts/**/*.ts', '**/prisma/**/*.ts', '**/*.config.ts', '**/*.spec.ts', '**/*.int-spec.ts'],
    rules: {
      'no-console': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
    },
  },

  // Test files, where three rules that are right in production code are wrong here.
  //
  //  - unbound-method: `expect(service.method)` is how you assert on a spy. The rule
  //    is warning about a `this` binding the assertion never uses.
  //  - no-non-null-assertion: a test asserts a shape it has just constructed; making
  //    it defensive about its own fixtures obscures what is being tested.
  //  - require-await: an async stub that returns a literal is the clearest way to
  //    satisfy a Promise-returning interface.
  //
  // Turning these off here rather than sprinkling inline disables keeps the decision
  // in one reviewable place — and keeps them enforced everywhere that matters.
  {
    files: ['**/*.spec.ts', '**/*.int-spec.ts', '**/__tests__/**/*.ts', '**/test/**/*.ts'],
    rules: {
      '@typescript-eslint/unbound-method': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/require-await': 'off',
    },
  },
);

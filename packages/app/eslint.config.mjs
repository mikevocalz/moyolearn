import { baseConfig } from '@acme/config/eslint/base.mjs';
import {
  FORBID_BACKEND_DIRECT,
  FORBID_DEEP_IMPORTS,
  FORBID_DOMAIN_DEEP_IMPORTS,
  FORBID_FEATURES_FROM_COMPONENTS,
  FORBID_PAYLOAD_OUTSIDE_REPOSITORIES,
  FORBID_REPOSITORY_IMPORT,
  FORBID_WEB_RENDERING_FROM_NATIVE,
} from '@acme/config/eslint/boundaries.mjs';

export default [
  ...baseConfig(),
  {
    files: ['**/*.native.ts', '**/*.native.tsx', '**/*.shared.ts', '**/*.shared.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: FORBID_WEB_RENDERING_FROM_NATIVE },
      ],
      'no-restricted-globals': [
        'error',
        {
          name: 'window',
          message: 'Use a *.web file for browser globals; shared/native code must run under Metro.',
        },
        {
          name: 'document',
          message: 'Use a *.web file for DOM APIs; shared/native code must run under Metro.',
        },
      ],
    },
  },
  {
    // The product components (moved from packages/ui) keep the kit's rules:
    // browser motion libraries stay out of every file, not only native forks,
    // and nothing reaches up into a feature. Last on purpose — flat config
    // REPLACES a rule's options, so this one array has to carry every pattern
    // a component file is held to. Tests are exempt from the features ban: a
    // fixture may build a feature's data.
    files: ['components/**/*.ts', 'components/**/*.tsx'],
    ignores: ['components/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...FORBID_FEATURES_FROM_COMPONENTS,
            ...FORBID_WEB_RENDERING_FROM_NATIVE,
            ...FORBID_BACKEND_DIRECT,
            ...FORBID_DEEP_IMPORTS,
            ...FORBID_PAYLOAD_OUTSIDE_REPOSITORIES,
            ...FORBID_DOMAIN_DEEP_IMPORTS,
            ...FORBID_REPOSITORY_IMPORT,
          ],
        },
      ],
    },
  },
];

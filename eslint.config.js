import tseslint from 'typescript-eslint';

// Layer rules: simulation code must stay pure and deterministic (no DOM, GPU, clocks, unseeded random).
const simRestrictions = {
  files: ['src/engine/sim/**/*.ts', 'src/game/sim/**/*.ts'],
  rules: {
    'no-restricted-imports': ['error', { patterns: ['three', 'three/*', '**/view/**', '**/client/**'] }],
    'no-restricted-globals': ['error', 'window', 'document', 'performance', 'requestAnimationFrame', 'navigator', 'Date'],
    'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'Use the seeded Rng.' }],
  },
};

export default tseslint.config(
  { ignores: ['dist', 'node_modules', '.agent', 'assets-raw'] },
  ...tseslint.configs.recommended,
  { rules: { 'max-len': ['error', { code: 140 }], '@typescript-eslint/consistent-type-imports': 'error' } },
  simRestrictions,
  {
    files: ['src/engine/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: ['**/game/**'] }] },
  },
);

import assert from 'node:assert/strict';
import test from 'node:test';

import { configs, plugins, rules } from 'eslint-config-airbnb-extended';

import { internals } from '../eslint.config.mjs';

const { globExtensions, isJsOnly } = internals;

test('globExtensions expands brace lists', () => {
  assert.deepEqual(globExtensions('**/*.js'), ['.js']);
  assert.deepEqual(globExtensions('**/*.d.ts'), ['.ts']);
  assert.deepEqual(globExtensions('**/*.{js,mjs}'), ['.js', '.mjs']);
  assert.deepEqual(globExtensions('**/*.{js, ts}'), ['.js', '.ts']);
});

test('isJsOnly accepts entries that target only JavaScript', () => {
  assert.equal(isJsOnly({ files: ['**/*.js', '**/*.cjs', '**/*.mjs', '**/*.jsx'] }), true);
  assert.equal(isJsOnly({ files: ['**/*.{js,mjs}'] }), true);
});

test('isJsOnly rejects entries that reach beyond JavaScript', () => {
  assert.equal(isJsOnly({ files: ['**/*.js', '**/*.ts'] }), false);
  assert.equal(isJsOnly({ files: ['**/*.{js,ts}'] }), false);
  assert.equal(isJsOnly({ files: ['**/*.vue'] }), false);
  assert.equal(isJsOnly({ files: ['src/**'] }), false);
});

test('isJsOnly rejects entries with no usable scope', () => {
  assert.equal(isJsOnly({}), false);
  assert.equal(isJsOnly({ files: [] }), false);
});

// scopeTs replaces an entry's files wholesale and includeVue appends to them,
// so both depend on which scopes airbnb actually emits. Pin that set: a new or
// changed scope upstream needs a human decision, not silent adoption.
const AIRBNB_SCOPES = [
  '**/*.js,**/*.cjs,**/*.mjs',
  '**/*.js,**/*.cjs,**/*.mjs,**/*.jsx',
  '**/*.js,**/*.cjs,**/*.mjs,**/*.jsx,**/*.ts,**/*.cts,**/*.mts,**/*.tsx,**/*.d.ts',
  '**/*.cjs,**/*.cts',
  '**/*.mjs,**/*.mts',
  '**/*.ts,**/*.cts,**/*.mts,**/*.d.ts',
  '**/*.ts,**/*.cts,**/*.mts,**/*.tsx,**/*.d.ts',
];

test('the set of scopes airbnb emits is unchanged', () => {
  const entries = [
    plugins.stylistic,
    plugins.importX,
    plugins.node,
    plugins.typescriptEslint,
    ...configs.base.recommended,
    ...configs.node.recommended,
    ...configs.base.typescript,
    rules.base.importsStrict,
    rules.typescript.typescriptEslintStrict,
  ];

  const scopes = [...new Set(entries.map((entry) => entry.files.join(',')))].sort();

  assert.deepEqual(scopes, [...AIRBNB_SCOPES].sort());
});

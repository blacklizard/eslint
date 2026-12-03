# @blacklizard/eslint-blacklizard

## 2.0.0

### Major Changes

- d7cb9bb: Fix two config defects that changed what consumers were actually linting.

  Modern syntax now parses. `eslint-config-airbnb-extended` pins
  `parserOptions.ecmaVersion` to 2018, and espree honours that over
  `languageOptions.ecmaVersion`, so optional chaining, nullish coalescing, class
  fields, top-level await and `import.meta` were all fatal parse errors in
  `.js`, `.mjs`, `.cjs` and `.jsx`. A scoped override restores `latest`.

  Vue SFCs are no longer configured as CommonJS. The `.vue` glob was appended to
  every entry that was not JavaScript-only, including airbnb's CommonJS entry
  scoped to `.cjs`/`.cts`. SFCs resolved with `require` and `module` as globals
  and `n/no-unsupported-features/es-syntax` set to reject ESM syntax. Entries
  that configure a specific module system are now left alone, and `.cjs` and
  `.mjs` keep their own configuration.

  Both are covered by regression tests, each verified to fail without its fix.

  Also hardened: `@stylistic/eslint-plugin` is a declared dependency instead of
  being reached through airbnb-extended's internals; plugin configs that stop
  being flat-config objects now throw at load rather than silently linting
  nothing; and the eta tag regex no longer shares `lastIndex` between files.

- dc06455: Require ESLint 10.

  `peerDependencies.eslint` moves from `>=9` to `>=10` and `@eslint/js` bumps to
  `^10`, which adds three rules to `js.configs.recommended` — `no-unassigned-vars`,
  `no-useless-assignment` and `preserve-caught-error`. Existing code may report new
  errors under these.

  `typescript` and `tailwindcss` are now declared as optional peer dependencies so
  consumers control those versions instead of resolving them transitively.

  All plugin dependencies bumped to their latest releases: `@eslint/css` 1.4,
  `@html-eslint/*` 0.64, `@typescript-eslint/parser` 8.65,
  `eslint-config-airbnb-extended` 3.1.1, `eslint-plugin-better-tailwindcss` 4.7,
  `eslint-plugin-vue` 10.10, `vue-eslint-parser` 10.4.1.

### Patch Changes

- 8d3cd3b: Make a consumer's own `eslint.config.mjs` lint clean under this config.

  Tool config files may import devDependencies wherever they live.
  airbnb-extended already allows them in `eslint.config.*`, `vite.config.*`,
  test files and the like, but import-x matches those globs without `dot`, so
  `**` never crossed a dot-directory: a config file under `.config/` or
  `.claude/worktrees/`, or in any project whose absolute path has one when ESLint
  runs from outside it, was reported by `import-x/no-extraneous-dependencies`.
  airbnb's glob list is now re-applied through ESLint's own dot-safe matcher.

  `import config from '@blacklizard/eslint-blacklizard'` no longer warns
  `import-x/no-rename-default`. With a linked or workspace install, the default
  import warned under any name but `autoConfig`, and `import autoConfig` errored
  `import-x/no-named-as-default`. The default is the same array as before,
  exported through a binding named `config`.

  The README examples now import, then `export default`: the documented
  `export { default } from '@blacklizard/eslint-blacklizard'` one-liner failed
  `no-restricted-exports` in every project. A test lints each README example so
  they stay correct.

## 1.0.1

### Patch Changes

- Allow manual trigger of the publish workflow via workflow_dispatch.

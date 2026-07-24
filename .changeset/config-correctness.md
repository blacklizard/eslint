---
"@blacklizard/eslint-blacklizard": major
---

Fix two config defects that changed what consumers were actually linting.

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

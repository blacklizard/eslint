---
"@blacklizard/eslint-blacklizard": major
---

Require ESLint 10.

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

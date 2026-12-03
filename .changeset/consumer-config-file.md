---
"@blacklizard/eslint-blacklizard": patch
---

Make a consumer's own `eslint.config.mjs` lint clean under this config.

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

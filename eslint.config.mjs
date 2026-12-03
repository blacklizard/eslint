import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { includeIgnoreFile } from '@eslint/compat';
import cssPlugin from '@eslint/css';
import js from '@eslint/js';
import htmlPlugin from '@html-eslint/eslint-plugin';
import stylistic from '@stylistic/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import { defineConfig } from 'eslint/config';
import { configs, plugins, rules } from 'eslint-config-airbnb-extended';
import betterTailwind from 'eslint-plugin-better-tailwindcss';
import pluginVue from 'eslint-plugin-vue';

// Read via createRequire rather than an import attribute: this file ships as
// the package entry point, and import attributes are ES2025 syntax that older
// parsers in consumer toolchains still reject.
const packageJson = createRequire(import.meta.url)('./package.json');

const gitignorePath = path.resolve('.', '.gitignore');
// eslint-disable-next-line n/no-sync -- config loads synchronously at startup
const gitignoreConfig = existsSync(gitignorePath)
  ? [includeIgnoreFile(gitignorePath)]
  : [];

const VUE_GLOB = '**/*.vue';
const TS_FILES = ['**/*.ts', '**/*.tsx', '**/*.mts', '**/*.cts'];
const TS_VUE_FILES = [...TS_FILES, VUE_GLOB];
// Every file type that carries JS/TS rules — used to scope shared overrides
// so their @stylistic rules never reach .css/.html/.eta files.
const SCRIPT_FILES = [
  '**/*.js', '**/*.cjs', '**/*.mjs', '**/*.jsx',
  '**/*.ts', '**/*.cts', '**/*.mts', '**/*.tsx',
  VUE_GLOB,
];

const JS_EXTENSIONS = new Set(['.js', '.cjs', '.mjs', '.jsx']);

// Every extension a glob can match: '**/*.{js,mjs}' yields ['.js', '.mjs'],
// '**/*.ts' yields ['.ts']. Brace lists have to be expanded rather than
// pattern-matched, or a mixed list like '**/*.{js,ts}' reads as JavaScript.
const globExtensions = (glob) => {
  const braced = /\.\{([^{}]+)\}$/.exec(glob);

  if (braced === null) {
    return [path.extname(glob)];
  }

  return braced[1].split(',').map((extension) => `.${extension.trim()}`);
};

// True when an entry targets plain JavaScript and nothing else. Guards the
// scope rewrites below: an upstream entry that deliberately covers only JS
// must not be widened onto TypeScript or .vue files.
const isJsOnly = (entry) => Array.isArray(entry.files)
  && entry.files.length > 0
  && entry.files.flat().every(
    (glob) => globExtensions(glob).every((extension) => JS_EXTENSIONS.has(extension)),
  );

// Extensions that carry no module-system commitment. An entry scoped only to
// .mjs/.mts or .cjs/.cts is configuring one module system specifically.
const GENERAL_SCRIPT_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx']);

const targetsGeneralScripts = (entry) => entry.files.flat()
  .some((glob) => globExtensions(glob).some((extension) => GENERAL_SCRIPT_EXTENSIONS.has(extension)));

// Widen an airbnb flat-config entry so its rules also cover .vue SFCs.
// Entries that intentionally target plain JS are left untouched, as are
// module-system-specific ones: airbnb scopes a CommonJS config to .cjs/.cts,
// and widening it onto SFCs applied commonjs globals and an ESM-hostile
// n/no-unsupported-features/es-syntax to files that are always modules.
const includeVue = (entry) => {
  if (!Array.isArray(entry.files)
    || isJsOnly(entry)
    || !targetsGeneralScripts(entry)
    || entry.files.includes(VUE_GLOB)) {
    return entry;
  }

  return { ...entry, files: [...entry.files, VUE_GLOB] };
};

// Restrict TypeScript parsing + typed rules to the given globs, so the
// typescript-eslint parser never leaks onto plain .js/.mjs/.cjs files.
const scopeTs = (files) => (entry) => (isJsOnly(entry) ? entry : { ...entry, files });

// Give an unscoped entry a script-file scope, so its JS rules never reach
// .css/.html/.eta files when configs are combined in autoConfig.
const ensureScriptScope = (entry) => (Array.isArray(entry.files) ? entry : { ...entry, files: SCRIPT_FILES });

// Give an unscoped entry a .vue scope, so vue rules never reach other files.
const ensureVueScope = (entry) => (Array.isArray(entry.files) ? entry : { ...entry, files: [VUE_GLOB] });

// Plugins expose their shared configs as flat-config objects, which this file
// spreads. A plugin that migrates one to an array would spread into
// { 0: ..., 1: ... } — an entry that registers nothing and reports nothing,
// with no error anywhere. Fail at config load instead.
const asConfigObject = (config, source) => {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError(`${source} is no longer a flat-config object — eslint.config.mjs needs updating`);
  }

  return config;
};

// Extract the JavaScript from Eta exec tags (<% ... %>) while masking every
// other character with whitespace, so reported line/column numbers still
// point at the original .eta file. Interpolation (<%=), raw (<%~) and comment
// (<%#) tags are skipped — they hold expressions, not statements.
const ETA_TAG_SOURCE = '<%([\\s\\S]*?)%>';

// Code offset of an exec tag's inner JS, skipping a leading slurp char (_ or -).
const etaCodeStart = (match, inner) => match.index + 2 + (/^[_-]/.test(inner) ? 1 : 0);

// End offset of an exec tag's inner JS, skipping a trailing slurp char.
const etaCodeEnd = (match, inner) => match.index + 2 + inner.length - (/[_-]$/.test(inner) ? 1 : 0);

// Blank out a chunk, keeping newlines so line numbers are preserved.
const maskChunk = (chunk) => chunk.replace(/[^\n]/g, ' ');

const extractEtaScript = (text) => {
  // Built per call: a shared /g regex carries lastIndex between invocations,
  // so an early exit here would silently corrupt the next file's extraction.
  const tagPattern = new RegExp(ETA_TAG_SOURCE, 'g');
  let out = '';
  let cursor = 0;
  let match = tagPattern.exec(text);

  while (match !== null) {
    const inner = match[1];
    const isExecTag = !/^[=~#]/.test(inner);
    const tagEnd = match.index + match[0].length;
    const codeStart = isExecTag ? etaCodeStart(match, inner) : tagEnd;
    const codeEnd = isExecTag ? etaCodeEnd(match, inner) : tagEnd;

    out += maskChunk(text.slice(cursor, codeStart))
      + text.slice(codeStart, codeEnd)
      + maskChunk(text.slice(codeEnd, tagEnd));
    cursor = tagEnd;
    match = tagPattern.exec(text);
  }

  return out + maskChunk(text.slice(cursor));
};

// Processor that lets ESLint lint the JS inside .eta templates.
const etaProcessor = {
  meta: { name: 'blacklizard/eta', version: packageJson.version },
  preprocess: (text) => [{ text: extractEtaScript(text), filename: 'script.js' }],
  postprocess: (messageLists) => messageLists.flat(),
  supportsAutofix: false,
};

const baseEntries = [
  // ESLint recommended config
  {
    name: 'js/config',
    ...asConfigObject(js.configs.recommended, '@eslint/js configs.recommended'),
  },
  // Stylistic plugin
  plugins.stylistic,
  // Import X plugin
  plugins.importX,
  // Airbnb base recommended config
  ...configs.base.recommended,
  // Strict import rules
  rules.base.importsStrict,
];

const nodeEntries = [
  // Node plugin
  plugins.node,
  // Airbnb Node recommended config
  ...configs.node.recommended,
];

const typescriptEntries = [
  // TypeScript ESLint plugin
  plugins.typescriptEslint,
  // Airbnb base TypeScript config
  ...configs.base.typescript,
  // Strict TypeScript rules
  rules.typescript.typescriptEslintStrict,
  // Enable typed linting
  {
    name: 'blacklizard/typescript-project-service',
    languageOptions: {
      parserOptions: { projectService: true },
    },
  },
];

const vueEntries = [
  // eslint-plugin-vue flat recommended config
  ...pluginVue.configs['flat/recommended'],
  // TypeScript support inside <script lang="ts"> blocks
  {
    name: 'blacklizard/vue-typescript',
    files: [VUE_GLOB],
    languageOptions: {
      parserOptions: {
        parser: tsParser,
        projectService: true,
        extraFileExtensions: ['.vue'],
      },
    },
  },
];

// Tailwind class-attribute linting (eslint-plugin-better-tailwindcss).
// Consumers must set settings['better-tailwindcss'].entryPoint (Tailwind v4)
// or .tailwindConfig (v3) so class-resolution rules work.
const tailwindEntry = (files) => ({
  ...asConfigObject(betterTailwind.configs.recommended, 'eslint-plugin-better-tailwindcss configs.recommended'),
  name: 'blacklizard/tailwind',
  files,
});

// airbnb-extended pins parserOptions.ecmaVersion to 2018, and espree honours
// that over languageOptions.ecmaVersion — so optional chaining, nullish
// coalescing, class fields, top-level await and import.meta are all fatal
// parse errors without this. sourceType is deliberately left alone so .cjs
// files keep being parsed as scripts.
const languageOverrides = {
  name: 'blacklizard/language-options',
  files: SCRIPT_FILES,
  languageOptions: {
    ecmaVersion: 'latest',
    parserOptions: { ecmaVersion: 'latest' },
  },
};

const stylisticOverrides = {
  name: 'blacklizard/stylistic-overrides',
  files: SCRIPT_FILES,
  rules: {
    '@stylistic/lines-between-class-members': [
      'error',
      'always',
      { exceptAfterSingleLine: true },
    ],
  },
};

// House style applied in every scope this config lints, including the eta
// entry — which cannot inherit it from the airbnb configs it does not include.
const SHARED_STYLE_RULES = {
  'no-console': ['error', { allow: ['warn', 'error'] }],
  '@stylistic/semi': ['error', 'always'],
};

const blacklizardOverrides = {
  name: 'blacklizard/overrides',
  files: SCRIPT_FILES,
  rules: {
    ...SHARED_STYLE_RULES,
    curly: ['error', 'all'],
    'max-depth': ['error', 2],
    '@stylistic/padding-line-between-statements': [
      'error',
      // Blank line after the import block
      { blankLine: 'always', prev: 'import', next: '*' },
      { blankLine: 'any', prev: 'import', next: 'import' },
      // Blank line before return
      { blankLine: 'always', prev: '*', next: 'return' },
      // Blank line around block-like statements (if/for/while/switch/try)
      { blankLine: 'always', prev: 'block-like', next: '*' },
      { blankLine: 'always', prev: '*', next: 'block-like' },
      // Blank line around function declarations
      { blankLine: 'always', prev: 'function', next: '*' },
      { blankLine: 'always', prev: '*', next: 'function' },
    ],
    '@stylistic/max-len': [
      'error',
      {
        code: 120,
        tabWidth: 2,
        ignoreComments: true,
        ignoreUrls: true,
        ignoreStrings: true,
        ignoreTemplateLiterals: true,
        ignoreRegExpLiterals: true,
      },
    ],
  },
};

// Global ignores — applied regardless of .gitignore presence.
const ignores = {
  name: 'blacklizard/ignores',
  ignores: ['**/dist/**', '**/build/**', '**/coverage/**'],
};

// CSS linting via @eslint/css.
const cssEntry = {
  ...asConfigObject(cssPlugin.configs.recommended, '@eslint/css configs.recommended'),
  name: 'blacklizard/css',
  files: ['**/*.css'],
  language: 'css/css',
  languageOptions: { tolerant: true },
  rules: {
    ...cssPlugin.configs.recommended.rules,
    // Tailwind at-rules (@apply, @theme, @utility, @variant, @tailwind) are
    // not standard CSS — disable so they don't false-flag every Tailwind file.
    'css/no-invalid-at-rules': 'off',
  },
};

// HTML markup linting via @html-eslint.
const htmlEntry = {
  ...asConfigObject(htmlPlugin.configs['flat/recommended'], "@html-eslint configs['flat/recommended']"),
  name: 'blacklizard/html',
  files: ['**/*.html'],
  language: '@html-eslint/html',
};

// airbnb allows devDependencies in tool config and test files through the
// rule's own devDependencies globs, which import-x matches with minimatch and
// no `dot` option. `**` never crosses a dot-segment, so a config file under
// .config/ or .claude/worktrees/ — or in any project whose absolute path has
// one, when ESLint runs from outside it — was reported for importing the very
// packages it exists to configure. Re-apply airbnb's glob list through ESLint's
// own file matcher, which is dot-safe and resolved against the config file.
const EXTRANEOUS_DEPS_RULE = 'import-x/no-extraneous-dependencies';

const airbnbExtraneousDeps = [...baseEntries, ...typescriptEntries]
  .map((entry) => entry.rules?.[EXTRANEOUS_DEPS_RULE])
  .filter(Boolean);

if (airbnbExtraneousDeps.length === 0
  || !airbnbExtraneousDeps.every(([, options]) => Array.isArray(options?.devDependencies))) {
  throw new TypeError(`airbnb-extended no longer sets ${EXTRANEOUS_DEPS_RULE} devDependencies globs — eslint.config.mjs needs updating`);
}

const [extraneousDepsSeverity, extraneousDepsOptions] = airbnbExtraneousDeps.at(-1);
const DEV_DEPENDENCY_GLOBS = [...new Set(airbnbExtraneousDeps.flatMap(([, options]) => options.devDependencies))];
const SCRIPT_GLOB = '**/*.{js,cjs,mjs,jsx,ts,cts,mts,tsx,vue}';

const devDependencyFilesEntry = {
  name: 'blacklizard/dev-dependency-files',
  // Each glob is paired with SCRIPT_GLOB so a .css or .html file under test/
  // never receives an import-x rule its plugin is not registered for.
  files: DEV_DEPENDENCY_GLOBS.map((glob) => [glob, SCRIPT_GLOB]),
  rules: {
    [EXTRANEOUS_DEPS_RULE]: [extraneousDepsSeverity, { ...extraneousDepsOptions, devDependencies: true }],
  },
};

// Relaxed rules for test files.
const testOverrides = {
  name: 'blacklizard/test-overrides',
  files: [
    '**/*.{test,spec}.{js,mjs,cjs,jsx,ts,mts,cts,tsx,vue}',
    '**/__tests__/**',
  ],
  rules: {
    'no-unused-expressions': 'off',
    '@typescript-eslint/no-unused-expressions': 'off',
    '@stylistic/max-len': 'off',
    // Test files import relative ESM modules — Node requires the extension.
    'import-x/extensions': 'off',
    'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }],
  },
};

// TypeScript config: base + node + typescript rules for .js/.ts files.
export const typescriptConfig = defineConfig([
  ignores,
  // Ignore files and folders listed in .gitignore when present
  ...gitignoreConfig,
  ...baseEntries,
  ...nodeEntries,
  ...typescriptEntries.map(scopeTs(TS_FILES)),
  // Tailwind class linting for JSX/TSX
  tailwindEntry(['**/*.jsx', '**/*.tsx']),
  languageOverrides,
  stylisticOverrides,
  blacklizardOverrides,
  devDependencyFilesEntry,
  testOverrides,
]);

// Vue config: everything in the TypeScript config, widened to .vue SFCs,
// plus eslint-plugin-vue recommended rules.
export const vueConfig = defineConfig([
  ignores,
  // Ignore files and folders listed in .gitignore when present
  ...gitignoreConfig,
  ...baseEntries.map(includeVue),
  ...nodeEntries.map(includeVue),
  ...typescriptEntries.map(scopeTs(TS_VUE_FILES)),
  ...vueEntries,
  // Tailwind class linting for .vue SFCs and JSX/TSX
  tailwindEntry([VUE_GLOB, '**/*.jsx', '**/*.tsx']),
  languageOverrides,
  stylisticOverrides,
  blacklizardOverrides,
  devDependencyFilesEntry,
  testOverrides,
]);

// HTML config: @html-eslint recommended markup rules for .html files.
export const htmlConfig = defineConfig([
  ignores,
  // Ignore files and folders listed in .gitignore when present
  ...gitignoreConfig,
  htmlEntry,
]);

// CSS config: @eslint/css recommended rules for .css files.
export const cssConfig = defineConfig([
  ignores,
  // Ignore files and folders listed in .gitignore when present
  ...gitignoreConfig,
  cssEntry,
]);

// Attach the Eta processor to .eta files — extracts the JS from exec tags.
const etaProcessorEntry = {
  name: 'blacklizard/eta-processor',
  files: ['**/*.eta'],
  processor: etaProcessor,
};

// Lint the extracted JS blocks (virtual path: <file>.eta/<n>_script.js).
const etaRulesEntry = {
  name: 'blacklizard/eta',
  files: ['**/*.eta/*.js'],
  plugins: { '@stylistic': stylistic },
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'script',
  },
  rules: {
    // Off — template variables (it, layout data) are injected at render time.
    'no-undef': 'off',
    'no-unused-vars': 'off',
    'no-unused-expressions': 'off',
    strict: 'off',
    // Off — the extractor masks non-JS regions with whitespace to preserve
    // line numbers, which would otherwise trip every layout rule.
    '@stylistic/indent': 'off',
    '@stylistic/no-trailing-spaces': 'off',
    '@stylistic/no-multiple-empty-lines': 'off',
    '@stylistic/eol-last': 'off',
    '@stylistic/max-len': 'off',
    '@stylistic/padding-line-between-statements': 'off',
    '@stylistic/lines-around-comment': 'off',
    // Style — the airbnb configs are not part of etaConfig, so the rules they
    // would otherwise supply are restated here.
    ...SHARED_STYLE_RULES,
    eqeqeq: ['error', 'always'],
    'no-var': 'error',
    'prefer-const': 'error',
    '@stylistic/quotes': ['error', 'single', { avoidEscape: true }],
    '@stylistic/comma-dangle': ['error', 'always-multiline'],
  },
};

// Eta config: lints the JS inside <% %> exec tags of .eta templates.
// Scope-dependent rules are off — template data is injected at render time.
export const etaConfig = defineConfig([
  ignores,
  // Ignore files and folders listed in .gitignore when present
  ...gitignoreConfig,
  etaProcessorEntry,
  etaRulesEntry,
]);

// Auto config: all of the above in one. Every entry is scoped by file
// extension, so ESLint applies the right rules per file with no manual
// selection — .ts/.js, .vue, .html, .css and .eta all just work.
export const autoConfig = defineConfig([
  ignores,
  // Ignore files and folders listed in .gitignore when present
  ...gitignoreConfig,
  ...baseEntries.map(includeVue).map(ensureScriptScope),
  ...nodeEntries.map(includeVue).map(ensureScriptScope),
  ...typescriptEntries.map(scopeTs(TS_VUE_FILES)),
  ...vueEntries.map(ensureVueScope),
  // Tailwind class linting for .vue SFCs and JSX/TSX
  tailwindEntry([VUE_GLOB, '**/*.jsx', '**/*.tsx']),
  htmlEntry,
  cssEntry,
  etaProcessorEntry,
  etaRulesEntry,
  languageOverrides,
  stylisticOverrides,
  blacklizardOverrides,
  devDependencyFilesEntry,
  testOverrides,
]);

// Bound under its own name, the default export put consumers in a bind:
// `import config` warned import-x/no-rename-default (the default is named
// autoConfig) and `import autoConfig` errored import-x/no-named-as-default
// (that is also a named export). Naming the binding `config` makes the
// documented `import config from '@blacklizard/eslint-blacklizard'` lint clean
// while the default stays the very same array as autoConfig.
const config = autoConfig;

export default config;

// Not part of the supported surface — exported only so the scope-rewriting
// helpers can be tested directly. They guard against upstream shapes that
// eslint-config-airbnb-extended does not currently emit, so nothing else
// exercises them.
export const internals = { globExtensions, isJsOnly };

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { ESLint } from 'eslint';

import {
  autoConfig,
  cssConfig,
  etaConfig,
  htmlConfig,
  typescriptConfig,
  vueConfig,
} from '../eslint.config.mjs';

// Lint a snippet through a given config and return the triggered rule IDs.
const rulesFor = async (overrideConfig, code, filePath) => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig });
  const [result] = await eslint.lintText(code, { filePath });

  return result.messages.map((message) => message.ruleId);
};

// Lint a snippet and describe every problem as `ruleId: message`, with fatal
// parse errors (which have no ruleId) under `parse`.
const problemsFor = async (overrideConfig, code, filePath) => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig });
  const [result] = await eslint.lintText(code, { filePath });

  return result.messages.map((message) => `${message.ruleId ?? 'parse'}: ${message.message}`);
};

// Lint a snippet and return only the fatal parse errors it produced.
const parseErrorsFor = async (overrideConfig, code, filePath) => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig });
  const [result] = await eslint.lintText(code, { filePath });

  return result.messages.filter((message) => message.fatal).map((message) => message.message);
};

// Syntax newer than ES2018, which airbnb-extended's parserOptions pin rejects.
const MODERN_SYNTAX = {
  'optional chaining': 'const a = {};\nconst b = a?.x;\n',
  'nullish coalescing': 'const a = null;\nconst b = a ?? 1;\n',
  'class fields': 'class A {\n  x = 1;\n}\n',
  'top-level await': 'await Promise.resolve();\n',
  'import.meta': 'const u = import.meta.url;\n',
};

test('every config is exported as a non-empty array', () => {
  const configs = [autoConfig, typescriptConfig, vueConfig, htmlConfig, cssConfig, etaConfig];

  configs.forEach((config) => {
    assert.ok(Array.isArray(config));
    assert.ok(config.length > 0);
  });
});

test('typescriptConfig flags var, missing semicolon and console in .js', async () => {
  const rules = await rulesFor(typescriptConfig, 'var x = 1\nconsole.log(x)\n', 'sample.js');

  assert.ok(rules.includes('no-var'));
  assert.ok(rules.includes('@stylistic/semi'));
  assert.ok(rules.includes('no-console'));
});

Object.entries(MODERN_SYNTAX).forEach(([label, code]) => {
  test(`every script config parses ${label}`, async () => {
    const configs = { typescriptConfig, vueConfig, autoConfig };

    await Promise.all(Object.entries(configs).map(async ([name, config]) => {
      const errors = await parseErrorsFor(config, code, 'sample.mjs');

      assert.deepEqual(errors, [], `${name} failed to parse ${label}`);
    }));
  });
});

test('no entry was spread from an array instead of a config object', () => {
  const configs = {
    autoConfig, typescriptConfig, vueConfig, htmlConfig, cssConfig, etaConfig,
  };

  Object.entries(configs).forEach(([name, config]) => {
    config.forEach((entry, index) => {
      assert.ok(
        !Object.hasOwn(entry, '0'),
        `${name}[${index}] has numeric keys — a plugin config was spread as an array`,
      );
    });
  });
});

// Lint a fixture on disk and return the triggered rule IDs. Files are read
// from disk rather than passed as text so parserOptions.projectService can
// resolve test/fixtures/tsconfig.json and enable type-aware rules.
const rulesForFile = async (overrideConfig, filePath) => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig });
  const [result] = await eslint.lintFiles([filePath]);

  return result.messages.map((message) => message.ruleId);
};

// Tailwind's class-resolution rules need an entry point to resolve against.
const withTailwindEntryPoint = (config) => [...config, {
  name: 'test/tailwind-settings',
  files: ['**/*.tsx'],
  settings: { 'better-tailwindcss': { entryPoint: 'test/fixtures/tailwind.css' } },
}];

test('typescriptConfig applies type-aware rules to .ts', async () => {
  const rules = await rulesForFile(typescriptConfig, 'test/fixtures/sample.ts');

  assert.ok(rules.includes('@typescript-eslint/no-inferrable-types'));
  // Only reportable with type information, so this proves projectService works.
  assert.ok(rules.includes('@typescript-eslint/await-thenable'));
});

test('vueConfig lints SFC markup and the typed script block', async () => {
  const rules = await rulesForFile(vueConfig, 'test/fixtures/Sample.vue');

  assert.ok(rules.includes('vue/multi-word-component-names'));
  assert.ok(rules.includes('@typescript-eslint/no-inferrable-types'));
  assert.ok(rules.includes('@typescript-eslint/await-thenable'));
});

test('autoConfig covers .ts and .vue as well', async () => {
  const tsRules = await rulesForFile(autoConfig, 'test/fixtures/sample.ts');
  const vueRules = await rulesForFile(autoConfig, 'test/fixtures/Sample.vue');

  assert.ok(tsRules.includes('@typescript-eslint/await-thenable'));
  assert.ok(vueRules.includes('vue/multi-word-component-names'));
});

test('tailwind class order is checked in tsx', async () => {
  const rules = await rulesForFile(withTailwindEntryPoint(typescriptConfig), 'test/fixtures/Widget.tsx');

  assert.ok(rules.includes('better-tailwindcss/enforce-consistent-class-order'));
});

// Resolve the effective config for a path without parsing the file.
const resolvedConfig = async (overrideConfig, filePath) => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig });

  return eslint.calculateConfigForFile(filePath);
};

test('vue SFCs are configured as modules, not CommonJS scripts', async () => {
  await Promise.all([['vueConfig', vueConfig], ['autoConfig', autoConfig]].map(async ([name, config]) => {
    const resolved = await resolvedConfig(config, 'Sample.vue');
    const [, esSyntax] = resolved.rules['n/no-unsupported-features/es-syntax'];

    assert.ok(
      esSyntax.ignores.includes('modules'),
      `${name} applied the CommonJS es-syntax variant to .vue`,
    );
    assert.equal(resolved.languageOptions.globals.require, 'off', `${name} leaked require into .vue`);
    assert.equal(resolved.languageOptions.globals.module, 'off', `${name} leaked module into .vue`);
  }));
});

test('.cjs files keep the CommonJS configuration', async () => {
  const resolved = await resolvedConfig(vueConfig, 'legacy.cjs');
  const [, esSyntax] = resolved.rules['n/no-unsupported-features/es-syntax'];

  assert.deepEqual(esSyntax.ignores, []);
});

test('cssConfig flags empty blocks', async () => {
  const rules = await rulesFor(cssConfig, '.empty {}\n', 'sample.css');

  assert.ok(rules.includes('css/no-empty-blocks'));
});

test('cssConfig does not flag Tailwind at-rules', async () => {
  const rules = await rulesFor(cssConfig, '.tw {\n  @apply flex;\n}\n', 'sample.css');

  assert.ok(!rules.includes('css/no-invalid-at-rules'));
});

test('htmlConfig flags a missing img alt attribute', async () => {
  const rules = await rulesFor(htmlConfig, '<img src="x.png">\n', 'sample.html');

  assert.ok(rules.includes('@html-eslint/require-img-alt'));
});

test('etaConfig flags var and missing semicolon inside exec tags', async () => {
  const rules = await rulesFor(etaConfig, '<% var n = 1 %>\n', 'sample.eta');

  assert.ok(rules.includes('no-var'));
  assert.ok(rules.includes('@stylistic/semi'));
});

test('autoConfig lints js, css, html and eta from a single config', async () => {
  const jsRules = await rulesFor(autoConfig, 'var x = 1\n', 'sample.js');
  const cssRules = await rulesFor(autoConfig, '.empty {}\n', 'sample.css');
  const htmlRules = await rulesFor(autoConfig, '<img src="x.png">\n', 'sample.html');
  const etaRules = await rulesFor(autoConfig, '<% var n = 1 %>\n', 'sample.eta');

  assert.ok(jsRules.includes('no-var'));
  assert.ok(cssRules.includes('css/no-empty-blocks'));
  assert.ok(htmlRules.includes('@html-eslint/require-img-alt'));
  assert.ok(etaRules.includes('no-var'));
});

// import-x matches its devDependencies globs with minimatch and no `dot`
// option, so `**` never crosses a dot-segment. A config file anywhere under
// one was reported for importing a devDependency it legitimately uses.
test('tool config files may import devDependencies, even under a dot-directory', async () => {
  const code = "import changesets from '@changesets/cli';\n\nexport default changesets;\n";
  const configs = { typescriptConfig, vueConfig, autoConfig };
  const paths = ['eslint.config.mjs', '.config/eslint.config.mjs', '.config/prettier.config.mjs'];

  await Promise.all(Object.entries(configs).flatMap(([name, config]) => paths.map(async (filePath) => {
    const rules = await rulesFor(config, code, filePath);

    assert.ok(
      !rules.includes('import-x/no-extraneous-dependencies'),
      `${name} flagged a devDependency import in ${filePath}`,
    );
  })));
});

test('runtime files still may not import devDependencies', async () => {
  const code = "import changesets from '@changesets/cli';\n\nexport default changesets;\n";
  const rules = await rulesFor(autoConfig, code, '.config/src/index.mjs');

  assert.ok(rules.includes('import-x/no-extraneous-dependencies'));
});

// The default export was the autoConfig binding, so the documented
// `import config from` warned import-x/no-rename-default while
// `import autoConfig from` errored import-x/no-named-as-default. Both rules
// only see the package when it resolves outside node_modules (a linked or
// workspace install), so the import is linted from a sibling path here.
test('the documented default import lints clean', async () => {
  const code = "import config from '../../eslint.config.mjs';\n\nexport default [...config];\n";
  const rules = await rulesFor(autoConfig, code, 'test/fixtures/eslint.config.mjs');

  assert.ok(!rules.includes('import-x/no-rename-default'), 'import config warned no-rename-default');
  assert.ok(!rules.includes('import-x/no-named-as-default'), 'import config errored no-named-as-default');
});

// Every README example is meant to be pasted into a consumer's
// eslint.config.mjs, so each must lint clean under the config it documents.
// The headline `export { default } from …` one-liner failed
// no-restricted-exports. no-self-import is skipped: it fires only because the
// examples are linted inside this package.
test('every README usage example lints clean as an eslint.config.mjs', async () => {
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  const examples = [...readme.matchAll(/```js\n([\s\S]*?)```/g)].map(([, code]) => code);

  assert.ok(examples.length > 0, 'no js examples found in README.md');

  await Promise.all(examples.map(async (code) => {
    const problems = (await problemsFor(autoConfig, code, 'eslint.config.mjs'))
      .filter((problem) => !problem.startsWith('import-x/no-self-import'));

    assert.deepEqual(problems, [], `README example does not lint clean:\n${code}`);
  }));
});

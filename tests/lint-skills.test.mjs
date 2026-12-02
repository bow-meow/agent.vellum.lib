import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { lintRepo } from '../lint-skills.mjs';

let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'lint-skills-')); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

function put(path, text) {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const DESC = 'Use when testing the linter. Triggers — "lint it".';
const skill = (name, body, description = DESC) => `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`;

test('a clean plugin passes with no failures or warnings', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', 'Read [references/a.md](references/a.md) and run `node scripts/go.mjs`.'));
  put('alpha/skills/alpha/references/a.md', 'See [b](b.md) and [the top](#x).');
  put('alpha/skills/alpha/references/b.md', 'Leaf. [site](https://example.com)');
  put('alpha/skills/alpha/scripts/go.mjs', '');
  assert.deepEqual(lintRepo(root, ['alpha']), { failures: [], warnings: [] });
});

test('a relative link that does not resolve fails, from SKILL.md, a reference or an agent', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', '[gone](references/gone.md)'));
  put('alpha/agents/helper.md', '[also gone](../skills/alpha/nope.md)');
  const { failures } = lintRepo(root, ['alpha']);
  assert.ok(failures.some(f => f.includes('SKILL.md') && f.includes('references/gone.md')), failures.join('\n'));
  assert.ok(failures.some(f => f.includes('helper.md') && f.includes('nope.md')), failures.join('\n'));
});

test('a reference file nothing links to is an orphan; one reached through another reference is not', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', '[a](references/a.md)'));
  put('alpha/skills/alpha/references/a.md', '[b](b.md)');
  put('alpha/skills/alpha/references/b.md', 'leaf');
  put('alpha/skills/alpha/references/lonely.md', 'nobody links here');
  const { failures } = lintRepo(root, ['alpha']);
  assert.deepEqual(failures.filter(f => f.includes('orphan')).length, 1);
  assert.ok(failures.some(f => f.includes('orphan') && f.includes('lonely.md')));
});

test('a scripts/ file the skill names that does not exist fails', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', 'Run `node scripts/missing.mjs plan` then `scripts/here.mjs`.'));
  put('alpha/skills/alpha/scripts/here.mjs', '');
  const { failures } = lintRepo(root, ['alpha']);
  assert.deepEqual(failures.filter(f => f.includes('scripts/')).length, 1);
  assert.ok(failures.some(f => f.includes('scripts/missing.mjs')));
});

test('a plugin:name reference must be an agent or skill of a known plugin; unknown plugins are ignored', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', 'Dispatch `alpha:engineer`, `alpha:ghost`, use `alpha:extra`, and `other:thing`.'));
  put('alpha/agents/engineer.md', 'agent');
  put('alpha/skills/extra/SKILL.md', skill('extra', 'x'));
  const { failures } = lintRepo(root, ['alpha']);
  assert.deepEqual(failures.filter(f => f.includes('alpha:')).map(f => f.includes('alpha:ghost')), [true]);
});

test('a description over 1024 characters fails; one without Use when or Triggers only warns', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', 'x', `Use when x. Triggers — ${'y'.repeat(1030)}`));
  put('beta/skills/beta/SKILL.md', skill('beta', 'x', 'Does a thing for you.'));
  const r = lintRepo(root, ['alpha', 'beta']);
  assert.ok(r.failures.some(f => f.includes('alpha') && f.includes('1024')));
  assert.ok(r.warnings.some(w => w.includes('beta') && w.includes('Use when')));
  assert.ok(!r.failures.some(f => f.includes('beta')));
});

test('a reference named by path in text, or loaded by a script through its folder, is not an orphan', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', 'See `references/severity.md`.'));
  put('alpha/skills/alpha/references/severity.md', 'x');
  put('alpha/skills/alpha/references/dimensions/approach.md', 'x');
  put('alpha/skills/alpha/references/languages/go.md', 'x');
  put('alpha/skills/alpha/scripts/dispatch.mjs', "const p = join(dir, 'references', 'dimensions', `${k}.md`);\nfiles.push(ref('languages', `${l}.md`));");
  assert.deepEqual(lintRepo(root, ['alpha']).failures, []);
});

test('a script named as another plugin\'s, on a line naming that plugin, is checked there', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', "Change beta's `scripts/xrepo.mjs`; or our `scripts/ghost.mjs`."));
  put('beta/skills/beta/SKILL.md', skill('beta', 'x'));
  put('beta/skills/beta/scripts/xrepo.mjs', '');
  const { failures } = lintRepo(root, ['alpha', 'beta']);
  assert.deepEqual(failures.filter(f => f.includes('scripts/')).map(f => f.includes('ghost')), [true]);
});

test('links inside fenced code blocks are not checked', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', '```\n[example](not/real.md)\n```'));
  assert.deepEqual(lintRepo(root, ['alpha']).failures, []);
});

test('an orphan does not reach another orphan, nor itself by naming its own path', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', 'x'));
  put('alpha/skills/alpha/references/lonely.md', 'Header: references/lonely.md. See [l2](lonely2.md).');
  put('alpha/skills/alpha/references/lonely2.md', 'leaf');
  const orphans = lintRepo(root, ['alpha']).failures.filter(f => f.includes('orphan'));
  assert.equal(orphans.length, 2, orphans.join('\n'));
});

test('a quoted word equal to a subfolder name does not exempt the folder', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', 'Keep your `notes` short.'));
  put('alpha/skills/alpha/references/notes/stale.md', 'x');
  put('alpha/skills/alpha/references/go/stale.md', 'x');
  put('alpha/skills/alpha/scripts/run.mjs', "const mode = 'go';");
  const orphans = lintRepo(root, ['alpha']).failures.filter(f => f.includes('orphan'));
  assert.equal(orphans.length, 2, orphans.join('\n'));
});

test('a script named only in a fenced usage block is checked', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', '```\nnode scripts/missing.mjs\n```'));
  assert.ok(lintRepo(root, ['alpha']).failures.some(f => f.includes('scripts/missing.mjs')));
});

test('a script under a $VAR/ prefix is checked in the plugin the variable names', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', 'Run `node $B/scripts/there.mjs` and `node ${B}/scripts/gone.mjs`.'));
  put('beta/skills/beta/SKILL.md', skill('beta', 'x'));
  put('beta/skills/beta/scripts/there.mjs', '');
  const failures = lintRepo(root, ['alpha', 'beta'], { B: 'beta' }).failures.filter(f => f.includes('scripts/'));
  assert.deepEqual(failures.map(f => f.includes('gone.mjs')), [true], failures.join('\n'));
});

test('a malformed percent escape in a link is a failure, not a crash', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', '[x](references/a%zz.md)'));
  assert.ok(lintRepo(root, ['alpha']).failures.some(f => f.includes('a%zz.md')));
});

test('link targets: a #fragment to a missing file fails; %20, <…>, drive paths and indented fences behave', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha',
    '[a](references/gone.md#part) [b](references/my%20file.md) [c](<x y.md>) [d](C:/x.md)\n\n- item\n\n    ```\n    [e](not/real.md)\n    ```'));
  put('alpha/skills/alpha/references/my file.md', 'x');
  const failures = lintRepo(root, ['alpha']).failures;
  assert.deepEqual(failures, ['alpha/skills/alpha/SKILL.md: link to references/gone.md#part does not resolve']);
});

test('quoted and folded descriptions are read whole', () => {
  put('alpha/skills/alpha/SKILL.md', `---\nname: alpha\ndescription: "Use when x. Triggers — y."\n---\nx\n`);
  put('beta/skills/beta/SKILL.md', `---\nname: beta\ndescription: >-\n  Use when x.\n  Triggers — y.\n---\nx\n`);
  assert.deepEqual(lintRepo(root, ['alpha', 'beta']).warnings, []);
});

test('a reference named by a file that is itself reached by name or by folder is not an orphan', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', 'See `references/severity.md`.'));
  put('alpha/skills/alpha/references/severity.md', 'Headers are built as in posting.md.');
  put('alpha/skills/alpha/references/posting.md', 'x');
  put('alpha/skills/alpha/references/prompts/verify.md', 'Read references/format.md.');
  put('alpha/skills/alpha/references/format.md', 'x');
  put('alpha/skills/alpha/scripts/dispatch.mjs', "join(dir, 'references', 'prompts', name)");
  assert.deepEqual(lintRepo(root, ['alpha']).failures, []);
});

test('a link target with a bare space fails; a "title" after the path is allowed', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', '[a](references/my file.md) [b](references/b.md "B")'));
  put('alpha/skills/alpha/references/b.md', 'x');
  const failures = lintRepo(root, ['alpha']).failures;
  assert.deepEqual(failures, ['alpha/skills/alpha/SKILL.md: link to references/my file.md has a space; use %20 or <…>']);
});

test('a link inside an inline code span is an example, not a link', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', 'Write `[text](references/<lang>.md)` like this.'));
  assert.deepEqual(lintRepo(root, ['alpha']).failures, []);
});

test('a reference-style link definition is checked', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', 'See [the notes][n].\n\n[n]: references/gone.md'));
  assert.ok(lintRepo(root, ['alpha']).failures.some(f => f.includes('link to references/gone.md does not resolve')));
});

test('a reference linked from a sibling skill in the same plugin is not an orphan', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', 'x'));
  put('alpha/skills/alpha/references/shared.md', 'x');
  put('alpha/skills/extra/SKILL.md', skill('extra', '[s](../alpha/references/shared.md)'));
  assert.deepEqual(lintRepo(root, ['alpha']).failures, []);
});

test('an agent naming a script is checked against the plugin\'s skills', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', 'x'));
  put('alpha/skills/alpha/scripts/here.mjs', '');
  put('alpha/agents/helper.md', 'Run `node scripts/here.mjs`, then `node scripts/gone.mjs`.');
  const failures = lintRepo(root, ['alpha']).failures.filter(f => f.includes('scripts/'));
  assert.deepEqual(failures.map(f => f.includes('helper.md') && f.includes('gone.mjs')), [true], failures.join('\n'));
});

test('descriptions: indentation indicators, plain and double-quoted multi-line scalars, a BOM and escapes', () => {
  const long = 'y '.repeat(520);
  put('a/skills/a/SKILL.md', `---\nname: a\ndescription: >2\n  Use when x.\n  Triggers — y.\n---\nx\n`);
  put('b/skills/b/SKILL.md', `---\nname: b\ndescription: Use when x.\n  Triggers — y.\n---\nx\n`);
  put('c/skills/c/SKILL.md', `---\nname: c\ndescription: "Use when \\"x\\".\n  Triggers — y."\n---\nx\n`);
  put('d/skills/d/SKILL.md', `﻿---\nname: d\ndescription: Use when x. Triggers — y.\n---\nx\n`);
  put('e/skills/e/SKILL.md', `---\nname: e\ndescription: Use when x. Triggers — y.\n  ${long}\n---\nx\n`);
  const r = lintRepo(root, ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.failures.map(f => f.split(':')[0]), ['e/skills/e/SKILL.md']);
});

test('a plugin:name followed by a path is a path, not a reference; a bad reference names the plugin', () => {
  put('alpha/skills/alpha/SKILL.md', skill('alpha', 'Copy alpha:scripts/x.mjs; dispatch alpha:ghost.'));
  assert.deepEqual(lintRepo(root, ['alpha']).failures,
    ['alpha/skills/alpha/SKILL.md: alpha:ghost names no agent or skill of plugin alpha']);
});

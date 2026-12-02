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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dropFormattingOnly, formattingOnly, parseDiff, placeAnchor, inScope, isGenerated, stats, splitDiff } from '../anchors.mjs';

const basic = [
  'diff --git a/src/A.cs b/src/A.cs',
  'index 111..222 100644',
  '--- a/src/A.cs',
  '+++ b/src/A.cs',
  '@@ -10,4 +10,5 @@ class A',
  ' line10',
  '-old11',
  '+new11',
  '+new12',
  ' line13',
  ' line14',
  '',
].join('\n');

test('inScope holds an anchor to the re-review slices, and place --scope flags one outside them', () => {
  const slice = ['diff --git a/src/A.cs b/src/A.cs', '--- a/src/A.cs', '+++ b/src/A.cs', '@@ -0,0 +12,1 @@', '+new12', ''].join('\n');
  const scope = parseDiff(slice);
  assert.equal(inScope(scope, { path: 'src/A.cs', side: 'new', line: 12 }), true);
  assert.equal(inScope(scope, { path: 'src/A.cs', side: 'new', line: 14 }), false);
  assert.equal(inScope(scope, { path: 'other.cs', side: 'new', line: 1 }), false);
  const dir = mkdtempSync(join(tmpdir(), 'anch-'));
  writeFileSync(join(dir, 'pr.diff'), basic);
  writeFileSync(join(dir, 'scope.diff'), slice);
  writeFileSync(join(dir, 'f.json'), JSON.stringify([{ id: 'a', path: 'src/A.cs', line: 12 }, { id: 'b', path: 'src/A.cs', line: 14 }, { id: 'c', path: 'src/A.cs', line: 40 }]));
  const script = fileURLToPath(new URL('../anchors.mjs', import.meta.url));
  const run = extra => JSON.parse(execFileSync('node', [script, 'place', join(dir, 'pr.diff'), join(dir, 'f.json'), ...extra], { encoding: 'utf8' }));
  assert.deepEqual(run(['--scope', join(dir, 'scope.diff')]).map(p => [p.id, p.outOfScope ?? null]), [['a', false], ['b', true], ['c', null]]);
  assert.equal(run([]).some(p => 'outOfScope' in p), false, 'without --scope, nothing is flagged');
});

test('context and added lines are anchorable on the new side', () => {
  const f = parseDiff(basic).get('src/A.cs');
  assert.deepEqual([...f.newLines].sort((a, b) => a - b), [10, 11, 12, 13, 14]);
  assert.deepEqual([...f.oldLines], [11]);
  assert.equal(f.added, 2);
  assert.equal(f.removed, 1);
});

test('placeAnchor accepts diff lines and rejects lines outside hunks', () => {
  const files = parseDiff(basic);
  assert.deepEqual(placeAnchor(files, { path: 'src/A.cs', line: 12 }), { path: 'src/A.cs', side: 'new', line: 12 });
  assert.deepEqual(placeAnchor(files, { path: 'src/A.cs', line: 11, side: 'old' }), { path: 'src/A.cs', side: 'old', line: 11 });
  assert.equal(placeAnchor(files, { path: 'src/A.cs', line: 40 }), null);
  assert.equal(placeAnchor(files, { path: 'nope.cs', line: 1 }), null);
});

test('paths with spaces survive', () => {
  const d = basic.replaceAll('src/A.cs', 'Advanced Auditing/Db Components/Audit.sql');
  assert.ok(parseDiff(d).has('Advanced Auditing/Db Components/Audit.sql'));
});

test('hunk content that looks like a file header is treated as content', () => {
  const d = [
    'diff --git a/q.sql b/q.sql',
    '--- a/q.sql',
    '+++ b/q.sql',
    '@@ -1,2 +1,2 @@',
    '--- old sql comment',
    '+++i;',
    ' SELECT 1',
    '',
  ].join('\n');
  const f = parseDiff(d).get('q.sql');
  assert.equal(f.path, 'q.sql');
  assert.equal(f.removed, 1);
  assert.equal(f.added, 1);
  assert.deepEqual([...f.newLines].sort(), [1, 2]);
});

test('CRLF diffs parse the same as LF', () => {
  const f = parseDiff(basic.replaceAll('\n', '\r\n')).get('src/A.cs');
  assert.equal(f.added, 2);
  assert.ok(f.newLines.has(14));
});

test('no-newline markers and single-line hunk headers', () => {
  const d = [
    'diff --git a/x.txt b/x.txt',
    '--- a/x.txt',
    '+++ b/x.txt',
    '@@ -5 +5 @@',
    '-a',
    '\\ No newline at end of file',
    '+b',
    '\\ No newline at end of file',
    '',
  ].join('\n');
  const f = parseDiff(d).get('x.txt');
  assert.ok(f.newLines.has(5));
  assert.ok(f.oldLines.has(5));
});

test('deleted files key on the old path and anchor on the old side', () => {
  const d = [
    'diff --git a/gone.cs b/gone.cs',
    'deleted file mode 100644',
    '--- a/gone.cs',
    '+++ /dev/null',
    '@@ -1,2 +0,0 @@',
    '-a',
    '-b',
    '',
  ].join('\n');
  const files = parseDiff(d);
  assert.ok(files.get('gone.cs').deleted);
  assert.deepEqual(placeAnchor(files, { path: 'gone.cs', line: 2, side: 'old' }), { path: 'gone.cs', side: 'old', line: 2 });
});

test('binary files are recorded but never anchorable', () => {
  const d = ['diff --git a/i.png b/i.png', 'Binary files a/i.png and b/i.png differ', ''].join('\n');
  const files = parseDiff(d);
  assert.ok(files.get('i.png').binary);
  assert.equal(placeAnchor(files, { path: 'i.png', line: 1 }), null);
});

test('generated files are detected by name and by header', () => {
  const byName = parseDiff(basic.replaceAll('src/A.cs', 'UI/Form1.Designer.cs')).get('UI/Form1.Designer.cs');
  assert.ok(isGenerated(byName));
  const hdr = basic.replace('+new11', '+// Code generated by NatsCodeGen; DO NOT EDIT');
  assert.ok(isGenerated(parseDiff(hdr).get('src/A.cs')));
  assert.ok(!isGenerated(parseDiff(basic).get('src/A.cs')));
});

test('stats excludes generated files from the changed count', () => {
  const both = basic + basic.replaceAll('src/A.cs', 'package-lock.json');
  const s = stats(parseDiff(both));
  assert.equal(s.changed, 3);
  assert.equal(s.files.length, 2);
});

test('splitDiff groups by directory under the size cap', () => {
  const d = basic + basic.replaceAll('src/A.cs', 'src/B.cs') + basic.replaceAll('src/A.cs', 'lib/C.cs');
  const chunks = splitDiff(parseDiff(d), 6);
  assert.equal(chunks.length, 2);
  assert.deepEqual(chunks.map(c => c.files).flat().sort(), ['lib/C.cs', 'src/A.cs', 'src/B.cs']);
  assert.ok(chunks.every(c => c.text.startsWith('diff --git')));
});

test('C-quoted non-ASCII paths are decoded', () => {
  const d = ['diff --git "a/caf\\303\\251.cs" "b/caf\\303\\251.cs"', '--- "a/caf\\303\\251.cs"', '+++ "b/caf\\303\\251.cs"', '@@ -1 +1 @@', '-a', '+b', ''].join('\n');
  assert.ok(parseDiff(d).has('café.cs'));
});

test('header-only entries keep paths containing " b/"', () => {
  const d = ['diff --git a/dir b/x.bin b/dir b/x.bin', 'Binary files a/dir b/x.bin and b/dir b/x.bin differ', ''].join('\n');
  assert.ok(parseDiff(d).has('dir b/x.bin'));
});

test('formattingOnly: re-indent, reflow and line endings are formatting; a changed word or joined words are not', () => {
  assert.equal(formattingOnly(['-  foo(a, b);', '+    foo(a, b);']), true);
  assert.equal(formattingOnly(['-foo(a,', '-    b);', '+foo(a, b);']), true);
  assert.equal(formattingOnly(['-x = 1;\r', '+x = 1;']), true);
  assert.equal(formattingOnly(['-x = "a b";', '+x = "ab";']), false);
  assert.equal(formattingOnly(['-x = 1;', '+x = 2;']), false);
  assert.equal(formattingOnly([' keep']), false);
});

test('formattingOnly: lines moved past unchanged context are a change, not a reflow', () => {
  const moved = ['+{{~ end ~}}', '+{{~ end ~}}', ' {{~ if errText ~}}', ' - {{ line }}', ' {{~ end ~}}', '-{{~ end ~}}', '-{{~ end ~}}'];
  assert.equal(formattingOnly(moved), false);
  assert.equal(formattingOnly([' keep', '-foo(a,', '-    b);', '+foo(a, b);', ' keep']), true);
});

test('dropFormattingOnly drops formatting hunks, empty files and nothing else, and the result still parses', () => {
  const diff = [
    'diff --git a/a.cs b/a.cs', 'index 1..2 100644', '--- a/a.cs', '+++ b/a.cs',
    '@@ -1,3 +1,3 @@', ' keep', '-  foo();', '+    foo();', ' keep',
    '@@ -20,3 +20,3 @@', ' keep', '-x = 1;', '+x = 2;', ' keep',
    'diff --git a/b.cs b/b.cs', '--- a/b.cs', '+++ b/b.cs',
    '@@ -1,2 +1,2 @@', '-int  y;', '+int y;', ' keep',
    'diff --git a/c.yml b/c.yml', '--- a/c.yml', '+++ b/c.yml',
    '@@ -1,1 +1,1 @@', '-  a: 1', '+    a: 1',
    'diff --git a/d.cs b/e.cs', 'similarity index 90%', 'rename from d.cs', 'rename to e.cs', '--- a/d.cs', '+++ b/e.cs',
    '@@ -1,1 +1,1 @@', '-z;', '+  z;', '',
  ].join('\n');
  const { text, dropped } = dropFormattingOnly(diff);
  assert.deepEqual(dropped, [{ path: 'a.cs', hunks: 1 }, { path: 'b.cs', hunks: 1 }, { path: 'e.cs', hunks: 1 }]);
  const files = parseDiff(text);
  assert.deepEqual([...files.keys()], ['a.cs', 'c.yml', 'e.cs']);
  assert.deepEqual([files.get('a.cs').added, files.get('a.cs').removed, files.get('c.yml').added, files.get('e.cs').added], [1, 1, 1, 0]);
  assert.ok(files.get('a.cs').newLines.has(21) && !files.get('a.cs').newLines.has(2));
  assert.ok(text.endsWith('\n') && !/[^\n]diff --git/.test(text));
  assert.deepEqual(dropFormattingOnly('diff --git a/a.cs b/a.cs\n--- a/a.cs\n+++ b/a.cs\n@@ -1,1 +1,1 @@\n-a\n+b\n'), { text: 'diff --git a/a.cs b/a.cs\n--- a/a.cs\n+++ b/a.cs\n@@ -1,1 +1,1 @@\n-a\n+b\n', dropped: [] });
});

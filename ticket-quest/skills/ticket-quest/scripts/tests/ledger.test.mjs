import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { latestByKey, readRows, validateRow } from '../ledger.mjs';

const SCRIPT = fileURLToPath(new URL('../ledger.mjs', import.meta.url));

let tmp, root, ledgerFile;

const row = (over = {}) => ({
  v: 1, ts: '2026-11-01T00:00:00Z', ticket: 'SYM-1', skillCommit: 'c0', source: 'self', ref: 'r1',
  severity: 'Medium', category: 'correctness', path: 'a.cs', summary: 's', outcome: 'fixed', reason: 'r',
  step: 'verify', stepWhy: 'w', ...over,
});

function rowFile(content) {
  const f = join(tmp, `row-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(f, JSON.stringify(content));
  return f;
}

function cli(...args) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args, '--root', root], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

const lastLine = (r) => r.out.trim().split('\n').at(-1);

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ledger-'));
  root = join(tmp, 'ticket-work');
  mkdirSync(root);
  ledgerFile = join(root, '_ledger', 'misses.jsonl');
});

afterEach(() => rmSync(tmp, { recursive: true, force: true }));

test('validateRow names each bad field', () => {
  const errs = validateRow({ ticket: 'SYM-1', source: 'judge', outcome: 'gone', step: 'x' });
  assert.ok(errs.some(e => e.includes('source')));
  assert.ok(errs.some(e => e.includes('outcome')));
  assert.ok(errs.some(e => e.includes('step')));
});

test('validateRow accepts a full row', () => {
  assert.deepEqual(validateRow(row()), []);
});

test('readRows skips a torn last line', () => {
  const f = join(tmp, 'm.jsonl');
  writeFileSync(f, JSON.stringify(row()) + '\n{"ticket":"SYM-');
  const { rows, skipped } = readRows(f);
  assert.equal(skipped, 1);
  assert.equal(rows.length, 1);
});

test('readRows of a missing file is empty', () => {
  assert.deepEqual(readRows(join(tmp, 'none.jsonl')), { rows: [], skipped: 0 });
});

test('latestByKey keeps the last row per ticket|source|ref', () => {
  const out = latestByKey([row({ outcome: 'open' }), row({ outcome: 'fixed' }), row({ ref: 'r2' })]);
  assert.equal(out.length, 2);
  assert.equal(out.find(r => r.ref === 'r1').outcome, 'fixed');
});

test('add fills skillCommit from HANDOVER.md, matching the dir case-insensitively', () => {
  mkdirSync(join(root, 'sym-10146'));
  writeFileSync(join(root, 'sym-10146', 'HANDOVER.md'), 'ticket-quest: abc123def456\n# x');
  const r = cli('add', rowFile(row({ ticket: 'SYM-10146', skillCommit: undefined, ts: undefined })));
  assert.equal(r.code, 0, r.err);
  const [saved] = readRows(ledgerFile).rows;
  assert.equal(saved.skillCommit, 'abc123def456');
  assert.ok(saved.ts);
  assert.equal(JSON.parse(lastLine(r)).added, 1);
});

test('add with one invalid row in an array appends nothing and exits 1', () => {
  const r = cli('add', rowFile([row(), row({ outcome: 'nope' })]));
  assert.equal(r.code, 1);
  assert.match(r.err, /outcome/);
  assert.ok(!existsSync(ledgerFile));
});

test('version prints a JSON summary', () => {
  const r = cli('version');
  assert.equal(r.code, 0, r.err);
  assert.ok('skillCommit' in JSON.parse(lastLine(r)));
});

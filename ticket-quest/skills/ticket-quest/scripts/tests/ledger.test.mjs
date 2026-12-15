import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReport, commitAt, handoverVersion, latestByKey, readRows, rowsFromReview, validateRow } from '../ledger.mjs';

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

const finding = (over = {}) => ({
  n: 1, id: 'f1', repo: 'symmetryclassic', path: 'a.cs', line: 3, severity: 'Medium', status: 'change',
  reviewers: ['correctness', 'tests-design'], text: '**Issue:** the thing breaks.  \n**Fix:** do it.', state: 'open', ...over,
});
const review = (reviewedAt, findings, ticketKey = 'SYM-1') => ({ ticketKey, reviewedAt, repos: [], findings });

function writeReview(dir, findings, name = 'review-findings.json', reviewedAt = '2026-10-01T00:00:00Z') {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), JSON.stringify(review(reviewedAt, findings)));
}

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

test('rowsFromReview keeps the same id in two rounds as two refs', () => {
  const [a] = rowsFromReview(review('2026-10-01T00:00:00Z', [finding()]), 'user-review', null);
  const [b] = rowsFromReview(review('2026-10-02T00:00:00Z', [finding()]), 'user-review', null);
  assert.notEqual(a.ref, b.ref);
});

test('rowsFromReview maps a finding to a row', () => {
  const [r] = rowsFromReview(review('2026-10-01T00:00:00Z', [finding({ state: 'fixed', resolution: 'done in a.cs:3' })]), 'judge-r1', 'c1');
  assert.equal(r.ticket, 'SYM-1');
  assert.equal(r.ref, '2026-10-01T00:00:00Z#f1');
  assert.equal(r.category, 'correctness');
  assert.equal(r.summary, 'the thing breaks.');
  const [c] = rowsFromReview(review('2026-10-01T00:00:00Z', [finding({ text: '**Claim:** the thing breaks.\n\n**Risk:** it fails.' })]), 'judge-r1', 'c1');
  assert.equal(c.summary, 'the thing breaks.');
  assert.equal(r.outcome, 'fixed');
  assert.equal(r.reason, 'done in a.cs:3');
  assert.equal(r.step, 'unknown');
  assert.equal(r.skillCommit, 'c1');
  assert.deepEqual(validateRow(r), []);
});

test('rowsFromReview maps declined, Low/nit and no reviewers', () => {
  const [r] = rowsFromReview(review('t', [finding({ state: 'declined', severity: 'Low/nit', reviewers: undefined })]), 'user-review', null);
  assert.equal(r.outcome, 'dismissed');
  assert.equal(r.severity, 'Low/nit');
  assert.equal(r.category, 'unknown');
});

test('rowsFromReview takes step and stepWhy from the finding', () => {
  const [r] = rowsFromReview(review('t', [finding({ step: 'test-plan', stepWhy: 'wiring untested' })]), 'judge-r1', null);
  assert.equal(r.step, 'test-plan');
  assert.equal(r.stepWhy, 'wiring untested');
});

test('import-review twice adds nothing; after a fix it adds one row that wins', () => {
  const dir = join(root, 'SYM-1');
  writeReview(dir, [finding({ state: 'open' })]);
  assert.equal(JSON.parse(lastLine(cli('import-review', dir, '--source', 'judge-r1'))).imported, 1);
  assert.equal(JSON.parse(lastLine(cli('import-review', dir, '--source', 'judge-r1'))).imported, 0);
  writeReview(dir, [finding({ state: 'fixed' })]);
  assert.equal(JSON.parse(lastLine(cli('import-review', dir, '--source', 'judge-r1'))).imported, 1);
  const latest = latestByKey(readRows(ledgerFile).rows);
  assert.equal(latest.length, 1);
  assert.equal(latest[0].outcome, 'fixed');
});

test('import-review reads --file and needs --source', () => {
  const dir = join(root, 'SYM-1');
  writeReview(dir, [finding()], 'review-findings.prev.json');
  assert.equal(cli('import-review', dir).code, 1);
  const r = cli('import-review', dir, '--source', 'user-review', '--file', 'review-findings.prev.json');
  assert.equal(r.code, 0, r.err);
  assert.equal(readRows(ledgerFile).rows.length, 1);
});

function makeHistoryRepo(date) {
  const repo = join(tmp, 'vellum');
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', env: { ...process.env, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date } }).trim();
  mkdirSync(join(repo, 'ticket-quest'), { recursive: true });
  execFileSync('git', ['init', '--quiet', '-b', 'main', repo]);
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  writeFileSync(join(repo, 'ticket-quest', 'SKILL.md'), 'x');
  git('add', '.');
  git('commit', '--quiet', '-m', 'init');
  return { repo, commit: git('rev-parse', '--short=12', 'HEAD') };
}

test('commitAt picks the newest commit at or before the review', () => {
  const h = [{ commit: 'c3', date: '2026-11-03T00:00:00Z' }, { commit: 'c2', date: '2026-11-02T00:00:00Z' }];
  assert.equal(commitAt(h, '2026-11-02T12:00:00Z'), 'c2');
  assert.equal(commitAt(h, '2026-11-04T00:00:00Z'), 'c3');
  assert.equal(commitAt(h, '2026-10-01T00:00:00Z'), null);
});

test('backfill imports both generations, marks rows, skips _ dirs, and is idempotent', () => {
  const { repo, commit } = makeHistoryRepo('2026-09-01T00:00:00Z');
  writeReview(join(root, 'SYM-1'), [finding()], 'review-findings.prev.json', '2026-10-01T00:00:00Z');
  writeReview(join(root, 'SYM-1'), [finding()], 'review-findings.json', '2026-10-02T00:00:00Z');
  writeReview(join(root, '_tools'), [finding()]);
  const first = cli('backfill', '--history', repo);
  assert.equal(first.code, 0, first.err);
  assert.deepEqual(JSON.parse(lastLine(first)), { ok: true, tickets: 1, imported: 2, unchanged: 0 });
  const rows = readRows(ledgerFile).rows;
  assert.equal(rows.length, 2);
  assert.ok(rows.every(r => r.backfilled === true && r.source === 'user-review' && r.skillCommit === commit));
  assert.equal(JSON.parse(lastLine(cli('backfill', '--history', repo))).imported, 0);
});

test('backfill with no ticket-quest history exits 1', () => {
  const empty = join(tmp, 'empty');
  execFileSync('git', ['init', '--quiet', empty]);
  assert.equal(cli('backfill', '--history', empty).code, 1);
});

const pick = (o, ...keys) => Object.fromEntries(keys.map(k => [k, o[k]]));

test('misses and noise are split by source group', () => {
  const r = buildReport([row({ source: 'user-review' }), row({ ref: 'b', source: 'judge-r1' }), row({ ref: 'c', outcome: 'dismissed' })], [], {});
  assert.deepEqual(pick(r.perTicket[0], 'escaped', 'caught', 'noise'), { escaped: 1, caught: 1, noise: 1 });
});

test('the latest row per key decides the outcome', () => {
  const r = buildReport([row({ outcome: 'fixed' }), row({ outcome: 'dismissed' })], [], {});
  assert.deepEqual(pick(r.perTicket[0], 'caught', 'noise'), { caught: 0, noise: 1 });
});

test('a class is due at 3 misses across 2 tickets, never for unknown step', () => {
  const rows = [row({ ticket: 'SYM-1', ref: 'a' }), row({ ticket: 'SYM-1', ref: 'b' }), row({ ticket: 'SYM-2', ref: 'c' }),
                row({ ticket: 'SYM-3', ref: 'd', step: 'unknown' }), row({ ticket: 'SYM-4', ref: 'e', step: 'unknown' }), row({ ticket: 'SYM-4', ref: 'f', step: 'unknown' })];
  assert.deepEqual(buildReport(rows, [], {}).due.map(d => d.step), ['verify']);
});

test('3 misses on one ticket are not due', () => {
  const rows = [row({ ref: 'a' }), row({ ref: 'b' }), row({ ref: 'c' })];
  assert.deepEqual(buildReport(rows, [], {}).due, []);
});

test('an action resets its class and reports rates before and after', () => {
  const action = { id: 'a1', ts: '2026-11-15T00:00:00Z', step: 'verify', category: 'correctness', kind: 'scenario' };
  const early = { ts: '2026-11-01T00:00:00Z' }, late = { ts: '2026-11-20T00:00:00Z' };
  const rows = [row({ ticket: 'SYM-1', ref: 'a', ...early }), row({ ticket: 'SYM-1', ref: 'b', ...early }),
                row({ ticket: 'SYM-2', ref: 'c', ...early }), row({ ticket: 'SYM-3', ref: 'd', ...late })];
  const r = buildReport(rows, [action], {});
  assert.equal(r.due.length, 0);
  assert.equal(r.actions[0].ratePerTicketBefore, 1.5);
  assert.equal(r.actions[0].ratePerTicketAfter, 1);
});

test('bySkillCommit gives escaped and caught misses per ticket', () => {
  const rows = [row({ ticket: 'SYM-1', source: 'user-review', skillCommit: 'c1' }), row({ ticket: 'SYM-2', ref: 'b', source: 'user-review', skillCommit: 'c1' }),
                row({ ticket: 'SYM-2', ref: 'c', skillCommit: 'c1' })];
  assert.deepEqual(buildReport(rows, [], {}).bySkillCommit, [{ skillCommit: 'c1', tickets: 2, escapedPerTicket: 1, caughtPerTicket: 0.5 }]);
});

test('--ticket narrows perTicket only', () => {
  const r = buildReport([row({ ticket: 'SYM-1' }), row({ ticket: 'SYM-2', ref: 'b' })], [], { ticket: 'SYM-2' });
  assert.deepEqual(r.perTicket.map(t => t.ticket), ['SYM-2']);
  assert.equal(r.byClass[0].misses, 2);
});

test('action add numbers actions; settle: the last verdict per id wins', () => {
  const a = { step: 'verify', category: 'correctness', kind: 'scenario', commit: 'c9', note: 'n' };
  assert.equal(JSON.parse(lastLine(cli('action', 'add', rowFile(a)))).id, 'a1');
  assert.equal(JSON.parse(lastLine(cli('action', 'add', rowFile(a)))).id, 'a2');
  assert.equal(cli('action', 'settle', 'a1', 'no-effect', 'flat').code, 0);
  assert.equal(cli('action', 'settle', 'a1', 'worked', 'halved').code, 0);
  assert.equal(cli('action', 'settle', 'a1', 'great', 'x').code, 1);
  assert.equal(cli('action', 'add', rowFile({ ...a, kind: 'poster' })).code, 1);
  const r = JSON.parse(lastLine(cli('report', '--json')));
  assert.equal(r.actions.find(x => x.id === 'a1').verdict, 'worked');
});

test('add after a torn last line keeps the new row', () => {
  mkdirSync(join(root, '_ledger'));
  writeFileSync(ledgerFile, JSON.stringify(row({ ref: 'a' })) + '\n{"ticket":"SYM-');
  assert.equal(cli('add', rowFile(row({ ref: 'b' }))).code, 0);
  const { rows, skipped } = readRows(ledgerFile);
  assert.equal(skipped, 1);
  assert.deepEqual(rows.map(r => r.ref), ['a', 'b']);
});

test('action add after a torn last line keeps the new action', () => {
  mkdirSync(join(root, '_ledger'));
  writeFileSync(join(root, '_ledger', 'actions.jsonl'), '{"id":"a');
  const a = { step: 'verify', category: 'correctness', kind: 'scenario', commit: 'c9' };
  assert.equal(cli('action', 'add', rowFile(a)).code, 0);
  assert.equal(readRows(join(root, '_ledger', 'actions.jsonl')).rows.length, 1);
});

test('handoverVersion takes the first hex commit and ignores trailing text', () => {
  mkdirSync(join(root, 'SYM-1'));
  writeFileSync(join(root, 'SYM-1', 'HANDOVER.md'), 'ticket-quest: abc123def456, 9f8e7d6c5b4a\n');
  assert.equal(handoverVersion(root, 'SYM-1'), 'abc123def456');
});

test('import-review reads the version from the HANDOVER.md in the dir it was given', () => {
  const dir = join(root, 'SYM-1-j2');
  writeReview(dir, [finding()]);
  writeFileSync(join(dir, 'HANDOVER.md'), 'ticket-quest: 0123456789ab\n');
  assert.equal(cli('import-review', dir, '--source', 'judge-r1').code, 0);
  assert.equal(readRows(ledgerFile).rows[0].skillCommit, '0123456789ab');
});

test('action rows carry the ticket counts behind each rate', () => {
  const action = { id: 'a1', ts: '2026-11-15T00:00:00Z', step: 'verify', category: 'correctness', kind: 'scenario' };
  const rows = [row({ ticket: 'SYM-1', ref: 'a', ts: '2026-11-01T00:00:00Z' }), row({ ticket: 'SYM-2', ref: 'b', ts: '2026-11-01T00:00:00Z' }),
                row({ ticket: 'SYM-3', ref: 'c', ts: '2026-11-20T00:00:00Z' })];
  const [a] = buildReport(rows, [action], {}).actions;
  assert.equal(a.ticketsBefore, 2);
  assert.equal(a.ticketsAfter, 1);
});

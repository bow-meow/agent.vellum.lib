import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { latestByKey, readRows } from '../ledger.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { changedLines, checkFindings, checkLeftovers, checkPlan, checkProperties, checkRegression, checkRequirements, checkTestClaims, isCheckable, parseHandover } from '../close-check.mjs';

const SCRIPT = fileURLToPath(new URL('../close-check.mjs', import.meta.url));

let tmp, root;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'close-check-'));
  root = join(tmp, 'ticket-work');
  mkdirSync(root);
});

afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const SECTIONS = {
  goal: ['- SYM-1, repo symmetryclassic'],
  requirements: ['- [ ] a'],
  baseline: ['- today the planner sends every reader'],
  testPlan: ['- risk: a — the behaviour the ticket fixes, Planner.cs:42', '- no risk: label — visible at once',
    '- regression: Source\\Symmetry.TAS\\a.json — asserts a'],
  changed: ['- nothing yet'],
  left: ['- build it'],
  regression: ['Source\\Symmetry.TAS\\a.json | a | not run: not built yet'],
  tools: ['- none'],
};

function fullHandover(over = {}) {
  const s = { ...SECTIONS, ...over };
  return ['ticket-quest: abc1234', '# SYM-1 — title',
    '## Goal and repos', ...s.goal, '## Requirements', ...s.requirements,
    '## Baseline and impact', ...s.baseline, '## Test plan', ...s.testPlan,
    '## Changed and verified', ...s.changed, '## Left and next step', ...s.left,
    '## Regression tests', ...s.regression, '## Tools', ...s.tools].join('\n');
}

function ticketDir(name, handover) {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'HANDOVER.md'), handover);
  return dir;
}

function cli(...args) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args, '--root', root], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr, summary: JSON.parse(r.stdout.trim().split('\n').at(-1)) };
}

test('parseHandover reads key, sections and the three requirement forms', () => {
  const h = parseHandover(['ticket-quest: abc1234', '# SYM-10776 — x', '## Requirements',
    '- [x] Skip current readers (evidence: PlanTests.SkipsCurrent 4 of 4)', '- [~] Rig check (dropped: needs ESG-2800)',
    '- [ ] Toast names readers'].join('\n'));
  assert.equal(h.key, 'SYM-10776');
  assert.deepEqual(h.requirements.map(r => r.state), ['x', '~', ' ']);
  assert.equal(h.requirements[0].text, 'Skip current readers');
  assert.equal(h.requirements[0].evidence, 'PlanTests.SkipsCurrent 4 of 4');
  assert.equal(h.requirements[1].dropped, 'needs ESG-2800');
});

test('parseHandover keys a section by its heading before any parenthesis', () => {
  const h = parseHandover('# SYM-1\n## Requirements (from the ticket)\n- [ ] a');
  assert.deepEqual(h.sections.Requirements, ['- [ ] a']);
});

test('isCheckable', () => {
  for (const s of ['`dotnet test`', 'Planner.cs:42', 'run 20261127-183625-28116', '14 of 14', '82/82 passed', '3 passed', 'b46fe78751']) {
    assert.ok(isCheckable(s), s);
  }
  for (const s of ['done', 'verified by hand', 'looks fine', '']) assert.ok(!isCheckable(s), s);
});

test('checkPlan refuses a pre-phase-1 handover by name, without throwing', () => {
  const r = checkPlan(parseHandover('# SYM-1\n## Open items, baseline, impact\n- something'));
  assert.ok(r.some(x => x.message.includes('missing section Requirements')));
  assert.ok(r.some(x => x.message.includes('missing section Test plan')));
});

test('checkPlan refuses a test-plan line without a reason and a missing regression line', () => {
  const r = checkPlan(parseHandover(fullHandover({ testPlan: ['- risk: rounding'] })));
  assert.ok(r.some(x => x.check === 'plan' && x.item === '- risk: rounding'));
  assert.ok(r.some(x => x.step === 'regression'));
});

test('checkPlan refuses a risk line whose reason names no file:line the change touches', () => {
  const untouched = '- risk: requests with a note still succeed — a contract nothing tests today';
  const r = checkPlan(parseHandover(fullHandover({ testPlan: [...SECTIONS.testPlan, untouched] })));
  assert.deepEqual(r.map(x => [x.check, x.item, x.step]), [['plan', untouched, 'test-plan']]);
  const noRisk = '- no risk: requests with a note still succeed — the change cannot alter it';
  assert.deepEqual(checkPlan(parseHandover(fullHandover({ testPlan: [...SECTIONS.testPlan, noRisk] }))), []);
});

const STATE = '- state: upgrade: Idle → Queued (Start) → Downloading → Applying → Done | Failed (Apply, timeout job)';
const PROPERTY = '- property (invariant, bounded): a reader\'s upgradeState always matches its latest report, also after a reload — UpgradeReloadTests via OnReload; proof: proofs\\state-matches-report.txt';

test('checkPlan accepts state and property lines, and a state line with no properties yet', () => {
  assert.deepEqual(checkPlan(parseHandover(fullHandover({ testPlan: [...SECTIONS.testPlan, STATE, PROPERTY] }))), []);
  assert.deepEqual(checkPlan(parseHandover(fullHandover({ testPlan: [...SECTIONS.testPlan, STATE] }))), []);
});

test('checkPlan refuses a property with an unknown kind or level, or no proof', () => {
  const bad = ['- property (vibe, sampled): x can be false — T; proof: proofs\\x.txt',
    '- property (invariant, mostly): x can be false — T; proof: proofs\\x.txt',
    '- property (invariant, bounded): x can be false — T'];
  const r = checkPlan(parseHandover(fullHandover({ testPlan: [...SECTIONS.testPlan, ...bad] })));
  for (const line of bad) assert.ok(r.some(x => x.check === 'plan' && x.item === line), line);
});

test('checkProperties refuses a missing, empty or outside proof, and passes one that holds output', () => {
  const dir = join(root, 'SYM-1');
  mkdirSync(join(dir, 'proofs'), { recursive: true });
  const h = (proof) => parseHandover(fullHandover({ testPlan: [...SECTIONS.testPlan,
    `- property (liveness, sampled): an Applying reader reaches Done or Failed — T; proof: ${proof}`] }));
  assert.equal(checkProperties(h('proofs\\none.txt'), dir)[0].check, 'property');
  writeFileSync(join(dir, 'proofs', 'empty.txt'), '');
  assert.equal(checkProperties(h('proofs\\empty.txt'), dir).length, 1);
  writeFileSync(join(tmp, 'outside.txt'), 'FAIL');
  assert.equal(checkProperties(h('..\\..\\outside.txt'), dir).length, 1);
  writeFileSync(join(dir, 'proofs', 'ok.txt'), 'FAIL UpgradeReloadTests: planted defect: OnReload resets state');
  assert.deepEqual(checkProperties(h('proofs\\ok.txt'), dir), []);
  assert.deepEqual(checkProperties(parseHandover(fullHandover()), dir), []);
});

test('checkPlan names the property form when a property line is malformed', () => {
  const r = checkPlan(parseHandover(fullHandover({ testPlan: [...SECTIONS.testPlan, '- property (invariant, bounded): x — T'] })));
  assert.match(r.find(x => x.check === 'plan').message, /invariant\|precondition\|postcondition\|liveness.*; proof: proofs\\<name>\.txt/);
});

test('checkProperties refuses a state machine with no property, and a proof path that is a directory', () => {
  const dir = join(root, 'SYM-1');
  mkdirSync(join(dir, 'proofs', 'adir'), { recursive: true });
  const r = checkProperties(parseHandover(fullHandover({ testPlan: [...SECTIONS.testPlan, STATE] })), dir);
  assert.deepEqual(r.map(x => [x.check, x.step]), [['property', 'test-plan']]);
  const d = checkProperties(parseHandover(fullHandover({ testPlan: [...SECTIONS.testPlan, STATE,
    '- property (invariant, bounded): x can be false — T; proof: proofs\\adir'] })), dir);
  assert.equal(d.length, 1);
});

test('checkPlan refuses a requirement line in no known form', () => {
  const r = checkPlan(parseHandover(fullHandover({ requirements: ['- [x] a, done'] })));
  assert.ok(r.some(x => x.item === '- [x] a, done'));
});

test('checkPlan passes a complete plan', () => {
  assert.deepEqual(checkPlan(parseHandover(fullHandover())), []);
});

test('plan CLI exits 1 listing each refusal, 0 when complete', () => {
  const bad = cli('plan', ticketDir('SYM-1', fullHandover({ testPlan: ['- risk: rounding'] })));
  assert.equal(bad.code, 1);
  assert.equal(bad.summary.refusals, 2);
  assert.match(bad.out, /risk: rounding/);
  const good = cli('plan', ticketDir('SYM-2', fullHandover()));
  assert.equal(good.code, 0, good.out);
  assert.equal(good.summary.refusals, 0);
});

test('plan CLI exits 2 when there is no HANDOVER.md', () => {
  const dir = join(root, 'SYM-3');
  mkdirSync(dir);
  assert.equal(cli('plan', dir).code, 2);
});

test('checkRequirements', () => {
  const r = checkRequirements(parseHandover(fullHandover({ requirements: [
    '- [ ] a', '- [x] b (evidence: done)', '- [x] c (evidence: `dotnet test` 4 of 4)', '- [~] d (dropped: )', '- [~] e (dropped: needs a rig)'] })));
  assert.deepEqual(r.map(x => x.item), ['a', 'b', 'd']);
  assert.ok(r.every(x => x.check === 'requirement' && x.step === 'scope'));
});

test('checkTestClaims refuses missing and zero counts, accepts real ones', () => {
  const r = checkTestClaims(parseHandover(fullHandover({ changed: [
    '- unit tests pass', '- filter ran: 0 passed', '- smoke: 0/0 green', '- ReaderTests 82/82 passed', '- proofs: 14 of 14 proved',
    '- build is green: 3 passed'] })));
  assert.deepEqual(r.map(x => x.item), ['- unit tests pass', '- filter ran: 0 passed', '- smoke: 0/0 green']);
  assert.ok(r.every(x => x.check === 'test-count' && x.step === 'verify'));
});

test('checkRegression', () => {
  const r = checkRegression(parseHandover(fullHandover({ regression: [
    'a.json | x | run 20261127-183625-28116 passed', 'b.json | y | written, queued', 'c.json | z | written, not run: rig down',
    'd.json | w | written, not run'] })));
  assert.deepEqual(r.map(x => x.item.split(' |')[0]), ['b.json', 'd.json']);
});

test('close CLI refuses an unchecked requirement and passes a clean ticket', () => {
  const bad = cli('close', ticketDir('SYM-1', fullHandover()), '--no-ledger');
  assert.equal(bad.code, 1);
  assert.match(bad.out, /REFUSED requirement/);
  const good = cli('close', ticketDir('SYM-2', fullHandover({ requirements: ['- [x] a (evidence: `dotnet test` 4 of 4)'] })), '--no-ledger');
  assert.equal(good.code, 0, good.out);
});

test('checkFindings', () => {
  const review = { findings: [
    { id: 'f1', state: 'open' },
    { id: 'f2', state: 'fixed', resolution: 'guard added, Planner.cs:42' },
    { id: 'f3', state: 'dismissed', resolution: 'not needed' },
    { id: 'f4', state: 'dismissed', resolution: 'User decision: keep the pin' },
    { id: 'f5', state: 'dismissed', resolution: 'User decision: keep it' },
    { id: 'f6', state: 'deferred', status: 'blocking', resolution: 'cost: a day, needs a rig' },
    { id: 'f7', state: 'deferred', severity: 'Medium', resolution: 'cost: a day, needs a rig' },
    { id: 'f8', state: 'deferred', severity: 'Low' },
  ] };
  const decisions = '| 2026-12-01 | judge | f4: keep the pin | user said "keep it, it is local" | guess. | keep |';
  const r = checkFindings(review, decisions);
  assert.deepEqual(r.map(x => x.item), ['f1', 'f3', 'f5', 'f6', 'f8']);
  assert.ok(r.every(x => x.check === 'finding' && x.step === 'judge'));
});

test('checkFindings with no review is empty', () => assert.deepEqual(checkFindings(null, ''), []));

test('close reads review-findings.json and DECISIONS.md from the ticket dir', () => {
  const dir = ticketDir('SYM-1', fullHandover({ requirements: ['- [x] a (evidence: `dotnet test` 4 of 4)'] }));
  writeFileSync(join(dir, 'review-findings.json'), JSON.stringify({ findings: [{ id: 'f9', state: 'open' }] }));
  const r = cli('close', dir, '--no-ledger');
  assert.equal(r.code, 1);
  assert.match(r.out, /REFUSED finding: .*f9/);
});

const RULES = [
  { id: 'justfile', kind: 'path', pattern: '(^|/)justfile$', why: 'helpers live in tools, not recipes' },
  { id: 'dev-pack-pin', kind: 'line', pattern: '99\.99\.99-alpha', why: 'a local SDK pack' },
];

function makeWorktree(dir) {
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();
  mkdirSync(dir, { recursive: true });
  execFileSync('git', ['init', '--quiet', '-b', 'main', dir]);
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  writeFileSync(join(dir, 'b.cs'), 'old\n');
  git('add', '.');
  git('commit', '--quiet', '-m', 'base');
  git('checkout', '--quiet', '-b', 'akt/SYM-1_x');
  writeFileSync(join(dir, 'a.cs'), 'committed\n');
  git('add', 'a.cs');
  git('commit', '--quiet', '-m', 'a');
  writeFileSync(join(dir, 'b.cs'), 'old\nuncommitted\n');
  writeFileSync(join(dir, 'repro-x.ps1'), 'Write-Host untracked\n');
  return dir;
}

test('changedLines sees committed, uncommitted and untracked changes', () => {
  const wt = makeWorktree(join(tmp, 'wt'));
  const c = changedLines(wt, 'main');
  assert.deepEqual([...c.paths].sort(), ['a.cs', 'b.cs', 'repro-x.ps1']);
  assert.ok(c.added.some(a => a.path === 'b.cs' && a.line === 'uncommitted'));
  assert.ok(c.added.some(a => a.path === 'repro-x.ps1' && a.line === 'Write-Host untracked'));
  assert.ok(!c.added.some(a => a.line === 'old'));
});

test('checkLeftovers refuses a justfile and a dev-pack pin, lists a waived pin as local only', () => {
  const changes = { paths: ['justfile', 'Directory.Build.props'], added: [{ path: 'Directory.Build.props', line: '<Version>99.99.99-alpha</Version>' }] };
  const none = checkLeftovers(changes, RULES, [], 'symmetryclassic');
  assert.deepEqual(none.refusals.map(r => r.item), ['justfile: justfile', 'dev-pack-pin: Directory.Build.props']);
  assert.ok(none.refusals.every(r => r.check === 'leftover' && r.step === 'verify'));
  const waivers = [{ repo: 'symmetryclassic', pattern: '99\.99\.99-alpha', reason: 'local SDK pack', localOnly: true }];
  const waived = checkLeftovers(changes, RULES, waivers, 'symmetryclassic');
  assert.deepEqual(waived.refusals.map(r => r.item), ['justfile: justfile']);
  assert.equal(waived.localOnly.length, 1);
  assert.equal(checkLeftovers(changes, RULES, waivers, 'other-repo').refusals.length, 2);
});

test('close exits 2 when a worktree has no --base', () => {
  const dir = ticketDir('SYM-1', fullHandover({ requirements: ['- [x] a (evidence: `dotnet test` 4 of 4)'] }));
  makeWorktree(join(dir, 'symmetryclassic'));
  const r = cli('close', dir, '--no-ledger');
  assert.equal(r.code, 2);
  assert.match(r.err, /symmetryclassic/);
});

test('close checks each worktree diff with the shipped leftover rules', () => {
  const dir = ticketDir('SYM-1', fullHandover({ requirements: ['- [x] a (evidence: `dotnet test` 4 of 4)'] }));
  const wt = makeWorktree(join(dir, 'symmetryclassic'));
  const r = cli('close', dir, '--base', 'symmetryclassic=main', '--no-ledger');
  assert.equal(r.code, 1);
  assert.match(r.out, /REFUSED leftover: .*repro-script: repro-x\.ps1/);
  rmSync(join(wt, 'repro-x.ps1'));
  assert.equal(cli('close', dir, '--base', 'symmetryclassic=main', '--no-ledger').code, 0);
});

const ledgerRows = () => readRows(join(root, '_ledger', 'misses.jsonl')).rows;

test('close writes one gate row per refusal and none on an unchanged re-run', () => {
  const dir = ticketDir('SYM-1', fullHandover({ requirements: ['- [ ] a', '- [ ] b'] }));
  cli('close', dir);
  cli('close', dir);
  const rows = ledgerRows();
  assert.equal(rows.length, 2);
  assert.ok(rows.every(r => r.source === 'gate' && r.ticket === 'SYM-1' && r.outcome === 'open' && r.step === 'scope'));
  assert.deepEqual(rows.map(r => r.ref).sort(), ['requirement:a', 'requirement:b']);
  assert.equal(rows[0].skillCommit, 'abc1234');
});

test('a fixed requirement closes its gate row as fixed', () => {
  const dir = ticketDir('SYM-1', fullHandover({ requirements: ['- [ ] a'] }));
  cli('close', dir);
  writeFileSync(join(dir, 'HANDOVER.md'), fullHandover({ requirements: ['- [x] a (evidence: `dotnet test` 3 of 3)'] }));
  assert.equal(cli('close', dir).code, 0);
  const latest = latestByKey(ledgerRows());
  assert.equal(latest.find(r => r.ref === 'requirement:a').outcome, 'fixed');
});

test('--no-ledger writes nothing, and plan never writes', () => {
  const dir = ticketDir('SYM-1', fullHandover());
  cli('close', dir, '--no-ledger');
  cli('plan', ticketDir('SYM-2', fullHandover({ testPlan: ['- risk: a'] })));
  assert.ok(!existsSync(join(root, '_ledger', 'misses.jsonl')));
});

test('checkRegression skips a markdown table header and accepts a count for a non-TAS row', () => {
  const r = checkRegression(parseHandover(fullHandover({ regression: [
    '| path | covers | command line |', '|---|---|---|', 'path | covers | run', '--- | --- | ---',
    '| UnitTests\ReaderTests.cs | planning | rig 2026-11-27: 24/24 passed |'] })));
  assert.deepEqual(r, []);
});

test('checkFindings accepts a fixed finding with a recorded fix, and a "User:" decision needs DECISIONS.md', () => {
  const review = { findings: [
    { id: 'f1', state: 'fixed', resolution: 'Two specs cover the toasts.', fix: { files: ['a.ts'], patch: 'diff' } },
    { id: 'f2', state: 'fixed', resolution: 'Two specs cover the toasts.', fix: { files: [] } },
    { id: 'f3', state: 'dismissed', resolution: 'User: accept the refusal while the store is down' },
  ] };
  assert.deepEqual(checkFindings(review, '').map(x => x.item), ['f2', 'f3']);
  assert.deepEqual(checkFindings(review, '| f3 | user said "accept it" |').map(x => x.item), ['f2']);
});

test('checkTestClaims judges test lines only, and accepts real count phrasings and run ids', () => {
  const r = checkTestClaims(parseHandover(fullHandover({ changed: [
    '- web: only device-data.service.ts passes [] and null',
    '- CorrelationId passed through to the handler',
    '- ng build passes',
    '- full web suite 106 files / 1315 pass',
    '- 21 files / 200 tests pass',
    '- TAS run 20261130-135644-45376: passed (56 steps)',
    '- unit tests pass',
    '- tests passed: 0 of 4 ran'] })));
  assert.deepEqual(r.map(x => x.item), ['- unit tests pass', '- tests passed: 0 of 4 ran']);
});

test('checkPlan refuses a Requirements line that is not a requirement', () => {
  const r = checkPlan(parseHandover(fullHandover({ requirements: ['- Skip readers already current', '* [ ] e'] })));
  assert.deepEqual(r.filter(x => x.step === 'scope').map(x => x.item), ['- Skip readers already current', '* [ ] e']);
});

test('zero-run evidence is refused in requirements and regression rows', () => {
  const h = parseHandover(fullHandover({
    requirements: ['- [x] a (evidence: 0 of 0 passed)'],
    regression: ['a.json | x | 0/0 passed'] }));
  assert.deepEqual(checkRequirements(h).map(x => x.item), ['a']);
  assert.equal(checkRegression(h).length, 1);
});

test('changedLines skips binary untracked files', () => {
  const wt = makeWorktree(join(tmp, 'wt'));
  writeFileSync(join(wt, 'pic.png'), Buffer.from([0x89, 0x50, 0x00, 0x48, 0x41, 0x43, 0x4b, 0x0a]));
  const c = changedLines(wt, 'main');
  assert.ok(c.paths.includes('pic.png'));
  assert.ok(!c.added.some(a => a.path === 'pic.png'));
});

test('a bad waiver pattern exits 2 with a summary line', () => {
  const dir = ticketDir('SYM-1', fullHandover({ requirements: ['- [x] a (evidence: `dotnet test` 4 of 4)'] }));
  makeWorktree(join(dir, 'symmetryclassic'));
  mkdirSync(join(root, '_ledger'), { recursive: true });
  writeFileSync(join(root, '_ledger', 'waivers.json'), JSON.stringify([{ repo: 'symmetryclassic', pattern: '(', localOnly: true }]));
  const r = cli('close', dir, '--base', 'symmetryclassic=main', '--no-ledger');
  assert.equal(r.code, 2);
  assert.match(r.summary.error, /waivers\.json/);
});

test('a fixed finding with a recorded fix passes even when its resolution starts "User:"', () => {
  const review = { findings: [{ id: 'f16', state: 'fixed', resolution: 'User: format checks only', fix: { files: ['a.cs'] } }] };
  assert.deepEqual(checkFindings(review, ''), []);
});

test('close also checks round 1 in review-findings.prev.json', () => {
  const dir = ticketDir('SYM-1', fullHandover({ requirements: ['- [x] a (evidence: `dotnet test` 4 of 4)'] }));
  writeFileSync(join(dir, 'review-findings.prev.json'), JSON.stringify({ findings: [{ id: 'f1', state: 'open' }] }));
  writeFileSync(join(dir, 'review-findings.json'), JSON.stringify({ findings: [] }));
  const r = cli('close', dir, '--no-ledger');
  assert.equal(r.code, 1);
  assert.match(r.out, /REFUSED finding: prev:f1/);
});

test('a waived finding passes only when its resolution names waivers.json', () => {
  const review = { findings: [
    { id: 'f1', state: 'waived', resolution: 'Waived: local pack (waivers.json)' },
    { id: 'f2', state: 'waived', resolution: 'fine' },
  ] };
  assert.deepEqual(checkFindings(review, '').map(x => x.item), ['f2']);
});

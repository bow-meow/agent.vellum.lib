import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { facts, factCheck, buildPairs, build, estimateTokens } from '../factcheck.mjs';

const script = fileURLToPath(new URL('../factcheck.mjs', import.meta.url));
const draft = '`SaveCardholder` checks then inserts without a unique constraint on BADGE_ID, so two saves at line 212 will create duplicates. Add a unique index or use `MERGE ... WITH (HOLDLOCK)`.';

test('facts extracts code spans, identifiers and numbers, not the header', () => {
  const f = facts('**blocking** · AI:Opus 5.5\n\n' + draft);
  assert.deepEqual(f.code, ['SaveCardholder', 'MERGE ... WITH (HOLDLOCK)']);
  assert.ok(f.idents.includes('BADGE_ID'));
  assert.ok(f.numbers.includes('212'));
  assert.ok(!f.numbers.includes('5'));
});

test('a faithful rewrite passes', () => {
  const final = "`SaveCardholder` checks then inserts, and there's no unique constraint on BADGE_ID, so two saves hitting line 212 at once will create duplicates. Add a unique index or use `MERGE ... WITH (HOLDLOCK)`.";
  assert.deepEqual(factCheck(draft, final), { ok: true, missing: [], certaintyDropped: false });
});

test('dropped identifiers and numbers are reported', () => {
  const r = factCheck(draft, '`SaveCardholder` can create duplicates. Add a unique index or use `MERGE ... WITH (HOLDLOCK)`.');
  assert.equal(r.ok, false);
  assert.ok(r.missing.includes('BADGE_ID'));
  assert.ok(r.missing.includes('212'));
});

test('softened certainty is reported', () => {
  const r = factCheck(draft, draft.replace('will create', 'might create'));
  assert.equal(r.certaintyDropped, true);
  assert.equal(r.ok, false);
});

test('an identifier moved from prose into a code span still counts', () => {
  assert.deepEqual(factCheck('allow $JS.FC.OBJ_applications.> here', 'allow `$JS.FC.OBJ_applications.>` here').missing, []);
});

test('a number is not satisfied by a longer number', () => {
  assert.ok(factCheck('off by 2 here', 'off by 21 here').missing.includes('2'));
});

// A confirmed finding with every posted part, so each test overrides only what it is about.
const found = extra => ({ id: 'f1', verdict: 'confirmed', severity: 'Low', sources: ['c-1'], category: 'concurrency', title: 'Racing saves',
  issue: 'i', impact: 'Saves fail.', criteria: ['Two saves never share a badge id.'], ...extra });

test('a fact moved between the claim and the criteria still counts', () => {
  const verified = { findings: [found({ severity: 'Medium', issue: 'Two saves race.', proof: 'Both check first.', criteria: ['BADGE_ID is unique.'] })] };
  const [p] = buildPairs(verified, [{ id: 'c-1', issue: 'Two saves race on BADGE_ID.', criteria: ['Saves never collide.'] }]);
  assert.equal(factCheck(p.draft.text, p.final.text).ok, true);
});

test('buildPairs takes the draft from the reviewer candidate and the status from the verifier severity', () => {
  const verified = { findings: [
    found({ sources: ['correctness-1'], title: 'Tidy title', issue: 'tidy issue', proof: 'tidy proof', criteria: ['tidy criterion'] }),
    { id: 'f2', verdict: 'dropped', sources: ['x-1'] },
  ] };
  const cands = [{ id: 'correctness-1', title: 'Original title', issue: 'Original issue with BADGE_ID.', proof: 'Line 212 inserts twice.',
    impact: 'Two badges share an id.', criteria: ['Original criterion.'] }];
  const [p, ...rest] = buildPairs(verified, cands);
  assert.equal(rest.length, 0);
  assert.equal(p.status, 'change');
  assert.deepEqual(p.draft, { title: 'Original title', issue: 'Original issue with BADGE_ID.', proof: 'Line 212 inserts twice.',
    impact: 'Two badges share an id.', criteria: ['Original criterion.'],
    claim: 'Original title\nOriginal issue with BADGE_ID.\nLine 212 inserts twice.\nTwo badges share an id.',
    text: 'Original title\nOriginal issue with BADGE_ID.\nLine 212 inserts twice.\nTwo badges share an id.\nOriginal criterion.' });
  assert.deepEqual(p.final, { title: 'Tidy title', issue: 'tidy issue', proof: 'tidy proof', impact: 'Saves fail.', criteria: ['tidy criterion'],
    claim: 'Tidy title\ntidy issue\ntidy proof\nSaves fail.', text: 'Tidy title\ntidy issue\ntidy proof\nSaves fail.\ntidy criterion' });
});

test('a legacy candidate is still a draft: a comment as the claim, a fix as its one criterion', () => {
  const [p] = buildPairs({ findings: [found()] }, [{ id: 'c-1', comment: 'Old style body.' }]);
  assert.deepEqual(p.draft, { title: '', issue: 'Old style body.', proof: '', impact: '', criteria: [], claim: 'Old style body.', text: 'Old style body.' });
  const [q] = buildPairs({ findings: [found()] }, [{ id: 'c-1', issue: 'Old issue.', impact: 'Old impact.', fix: 'Old fix.' }]);
  assert.deepEqual(q.draft.criteria, ['Old fix.']);
});

test('build formats the body from whichever side passed, and lints its style', () => {
  const verified = { findings: [
    found({ severity: 'Medium', issue: 'Two saves race on BADGE_ID.', proof: 'Both pass the check at line 212 before either inserts.',
      criteria: ['A second save with the same badge fails cleanly.'] }),
    found({ id: 'f2', severity: 'Low/nit', sources: ['c-2'], title: 'Shadowed field', issue: 'Rename it.', criteria: ['The name no longer hides the field.'] }),
  ] };
  const cands = [
    { id: 'c-1', issue: 'Two saves race on BADGE_ID.', proof: 'Both pass the check at line 212 before either inserts.' },
    { id: 'c-2', title: 'Shadowed field', issue: 'Rename `fooBar` — it hides the field.', criteria: ['`barCount` is the name.'] },
  ];
  const [a, b] = build(verified, cands, 'Opus 5.5');
  assert.equal(a.use, 'final');
  assert.equal(a.body, '🐙 **Concurrency | Must Fix — Racing saves**\n\n**Claim:** Two saves race on BADGE_ID.\n\n'
    + '**Evidence:** Both pass the check at line 212 before either inserts.\n\n**Risk:** Saves fail.\n\n'
    + '**Acceptance criteria:**\n\n- A second save with the same badge fails cleanly.\n\n_AI review · Opus 5.5_');
  assert.deepEqual(a.style, []);
  assert.equal(b.use, 'draft');
  assert.ok(b.body.startsWith('🐙 **Concurrency | Must Fix — Shadowed field**\n\n**Claim:** Rename `fooBar`'));
  assert.match(b.body, /\*\*Risk:\*\* Saves fail\./, 'a draft without an impact keeps verify\'s');
  assert.ok(b.style.includes('em dash'));
});

test('a draft missing a part takes verify\'s, so the fallback still posts a title, evidence, risk and criteria', () => {
  const verified = { findings: [found({ severity: 'Medium', issue: 'Saves race.', proof: 'Line 212 checks first.' })] };
  const [e] = build(verified, [{ id: 'c-1', issue: 'Two saves race on BADGE_ID.' }], 'Opus 5.5');
  assert.equal(e.use, 'draft');
  assert.equal(e.body, '🐙 **Concurrency | Must Fix — Racing saves**\n\n**Claim:** Two saves race on BADGE_ID.\n\n'
    + '**Evidence:** Line 212 checks first.\n\n**Risk:** Saves fail.\n\n**Acceptance criteria:**\n\n- Two saves never share a badge id.\n\n_AI review · Opus 5.5_');
});

test('estimateTokens charges each reviewer to its findings and shares the rest, adding up to the total', () => {
  const reviewersById = new Map([['f1', ['correctness']], ['f2', ['correctness', 'ticket-fit']], ['f3', ['tests-design']]]);
  const usage = { correctness: 100000, 'ticket-fit': 40000, 'tests-design': 20000, security: 30000, verify: 60000, recheck: 30000 };
  // Shared pool: security (no finding) + verify + recheck = 120000, 40000 each.
  const t = estimateTokens(reviewersById, usage);
  assert.equal(t.get('f1'), 50000 + 40000);
  assert.equal(t.get('f2'), 50000 + 40000 + 40000);
  assert.equal(t.get('f3'), 20000 + 40000);
  assert.equal([...t.values()].reduce((a, b) => a + b), 280000);
  assert.equal(estimateTokens(reviewersById, null).size, 0);
});

test('build puts each finding\'s attributed share in its header', () => {
  const verified = { findings: [
    found({ sources: ['correctness-1'], issue: 'Rename it.' }),
    found({ id: 'f2', severity: 'Low/nit', sources: ['ticket-fit-1'], issue: 'Drop it.' }),
  ] };
  const cands = [{ id: 'correctness-1', issue: 'Rename it.' }, { id: 'correctness-2' }, { id: 'ticket-fit-1', issue: 'Drop it.' }];
  const out = build(verified, cands, 'Opus 5.5', { correctness: 100000, 'ticket-fit': 60000, verify: 40000 });
  assert.deepEqual(out.map(e => e.tokens), [120000, 80000]);
});

test('build records the token estimate but keeps it out of the header', () => {
  const verified = { findings: [found({ sources: ['correctness-1'], issue: 'Rename it.' })] };
  const [e] = build(verified, [{ id: 'correctness-1', issue: 'Rename it.' }], 'Opus 5.5', { correctness: 50000, verify: 1500 });
  assert.equal(e.tokens, 51500);
  assert.ok(e.body.startsWith('🐙 **Concurrency | Must Fix — Racing saves**\n\n'));
});

test('build names each reviewer behind a merged finding once, in source order', () => {
  const verified = { findings: [found({ sources: ['correctness-1', 'security-2', 'correctness-3'], issue: 'Rename it.' })] };
  const cands = [{ id: 'correctness-1', issue: 'Rename it.' }, { id: 'security-2' }, { id: 'correctness-3' }];
  const [e] = build(verified, cands, 'Opus 5.5');
  assert.equal(e.reviewers.join(','), 'correctness,security');
  assert.ok(e.body.startsWith('🐙 **Concurrency | Must Fix'));
});

test('build takes verify\'s confidence and reason over the reviewer\'s, and keeps them out of the header', () => {
  const verified = { findings: [found({ sources: ['correctness-1'], issue: 'Rename it.', confidence: 'high', confidence_reason: 'traced both callers' })] };
  const [e] = build(verified, [{ id: 'correctness-1', issue: 'Rename it.', confidence: 'medium' }], 'Opus 5.5', { correctness: 50000, verify: 1500 });
  assert.deepEqual([e.confidence, e.confidenceReason], ['high', 'traced both callers']);
  assert.ok(e.body.startsWith('🐙 **Concurrency | Must Fix — Racing saves**\n\n'));
});

test('a medium finding posts what was not confirmed between the evidence and the risk', () => {
  const verified = { findings: [found({ severity: 'Medium', title: 'Ownerless badges', issue: 'Import throws on ownerless badges.',
    proof: '`Owner.Id` is read with no null check.', criteria: ['Ownerless badges import without an owner.'],
    confidence: 'medium', confidence_reason: 'Whether the import can run before owner sync.' })] };
  const [e] = build(verified, [{ id: 'c-1', issue: 'Import throws on ownerless badges.', proof: '`Owner.Id` is read with no null check.' }], 'Opus 5.5');
  assert.equal(e.body, '🐙 **Concurrency | Must Fix — Ownerless badges**\n\n**Claim:** Import throws on ownerless badges.\n\n'
    + '**Evidence:** `Owner.Id` is read with no null check.\n\n**Not confirmed:** Whether the import can run before owner sync.\n\n'
    + '**Risk:** Saves fail.\n\n**Acceptance criteria:**\n\n- Ownerless badges import without an owner.\n\n_AI review · Opus 5.5_');
});

test('build takes the header animal from verify\'s category, not the checklist or the reviewer', () => {
  const verified = { findings: [found({ severity: 'Low/nit', category: 'Naming', dimension: 'correctness', sources: ['tests-design-4'], issue: 'Line 1 loses its BOM.' })] };
  const [e] = build(verified, [{ id: 'tests-design-4', issue: 'Line 1 loses its BOM.' }], 'Opus 5.5');
  assert.ok(e.body.startsWith('🦝 **Naming | Must Fix'));
});

test('build refuses a finding with no category or one outside the list', () => {
  assert.throws(() => build({ findings: [found({ category: undefined })] }, [{ id: 'c-1' }], 'Opus 5.5'), /no category.*naming/s);
  assert.throws(() => build({ findings: [found({ category: 'design-quality' })] }, [{ id: 'c-1' }], 'Opus 5.5'), /unknown category "design-quality"/);
});

test('build refuses a change finding with no impact or no criteria, and lets a note go without both', () => {
  const at = (severity, extra) => ({ findings: [found({ severity, title: 'Scope creep', issue: 'Scope creep.', ...extra })] });
  const cands = [{ id: 'c-1', issue: 'Scope creep.' }];
  assert.throws(() => build(at('Low/nit', { impact: '' }), cands, 'Opus 5.5'), /no impact/);
  assert.throws(() => build(at('Low/nit', { criteria: [] }), cands, 'Opus 5.5'), /no acceptance criteria/);
  assert.equal(build(at('Info', { impact: '', criteria: [] }), cands, 'Opus 5.5')[0].body,
    '🐙 **Concurrency | Note — Scope creep**\n\n**Claim:** Scope creep.\n\n_AI review · Opus 5.5_');
});

test('build refuses a finding with no title, and a High or Medium one with no evidence', () => {
  assert.throws(() => build({ findings: [found({ title: '' })] }, [{ id: 'c-1' }], 'Opus 5.5'), /no title/);
  assert.throws(() => build({ findings: [found({ severity: 'Medium' })] }, [{ id: 'c-1' }], 'Opus 5.5'), /no evidence/);
  assert.doesNotThrow(() => build({ findings: [found({ severity: 'Low' })] }, [{ id: 'c-1' }], 'Opus 5.5'));
});

test('a high finding posts no not-confirmed line, even with a reason', () => {
  const verified = { findings: [found({ severity: 'Medium', proof: 'p', confidence: 'high', confidence_reason: 'traced the caller at a.cs:3' })] };
  assert.doesNotMatch(build(verified, [{ id: 'c-1', issue: 'i' }], 'Opus 5.5')[0].body, /Not confirmed/);
});

test('build refuses a low finding, which recheck should have settled, and a medium one with no reason', () => {
  const at = (confidence, confidence_reason) => ({ findings: [found({ confidence, confidence_reason })] });
  const cands = [{ id: 'c-1', issue: 'i' }];
  assert.throws(() => build(at('low'), cands, 'Opus 5.5'), /low confidence: run recheck/);
  assert.throws(() => build(at('medium'), cands, 'Opus 5.5'), /confidence_reason/);
  assert.throws(() => build(at(undefined), [{ ...cands[0], confidence: 'low' }], 'Opus 5.5'), /low confidence/);
});

test('build falls back to the first source reviewer\'s confidence and its reason, and leaves it out when there is none', () => {
  const cands = [{ id: 'correctness-1', issue: 'Rename it.' }, { id: 'security-1', confidence: 'medium', confidence_reason: 'the public name' }];
  const merged = { findings: [found({ severity: 'Low/nit', sources: ['correctness-1', 'security-1'], issue: 'Rename it.' })] };
  const [m] = build(merged, cands, 'Opus 5.5');
  assert.equal(m.confidence, 'medium');
  assert.match(m.body, /\*\*Not confirmed:\*\* the public name/);
  const bogus = { findings: [found({ severity: 'Low/nit', sources: ['correctness-1'], issue: 'Rename it.', confidence: 'certain' })] };
  const [e] = build(bogus, cands, 'Opus 5.5');
  assert.equal(e.confidence, null);
  assert.ok(e.body.startsWith('🐙 **Concurrency | Must Fix'));
});

test('CLI build --out writes one body file per finding', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fc-'));
  writeFileSync(join(dir, 'verified.json'), JSON.stringify({ findings: [found({ severity: 'Info', title: 'Scope creep', issue: 'Scope creep.', impact: '', criteria: [] })] }));
  writeFileSync(join(dir, 'cand-x.json'), JSON.stringify([{ id: 'c-1', issue: 'Scope creep.' }]));
  const out = JSON.parse(execFileSync('node', [script, 'build', join(dir, 'verified.json'), join(dir, 'cand-x.json'), '--out', dir], { encoding: 'utf8' }));
  assert.equal(out[0].id, 'f1');
  writeFileSync(join(dir, 'usage.json'), JSON.stringify({ c: 3000, verify: 1000 }));
  execFileSync('node', [script, 'build', join(dir, 'verified.json'), join(dir, 'cand-x.json'), '--out', dir, '--usage', join(dir, 'usage.json')]);
  assert.match(readFileSync(join(dir, 'body-f1.txt'), 'utf8'), /^🐙 \*\*Concurrency \| Note — Scope creep\*\*\n\n\*\*Claim:\*\* Scope creep\.\n\n_AI review · .+_$/);
});

test('criteria verify corrected are posted, though they drop the wrong criteria\'s identifiers', () => {
  const verified = { findings: [found({ issue: 'Upgraded servers log no timestamps.',
    criteria: ['`Configure<SimpleConsoleFormatterOptions>` sets the default and configuration can still override it.'], criteria_rewritten: true })] };
  const cands = [{ id: 'c-1', issue: 'Upgraded servers log no timestamps.', criteria: ['`AddSimpleConsole(o => o.UseUtcTimestamp = true)` is called.'] }];
  const [e] = build(verified, cands, 'Opus 5.5');
  assert.equal(e.use, 'final');
  assert.match(e.body, /Configure<SimpleConsoleFormatterOptions>/);
  assert.doesNotMatch(e.body, /AddSimpleConsole/);
});

test('corrected criteria still keep the claim\'s facts', () => {
  const verified = { findings: [found({ issue: 'Upgraded servers log nothing.', criteria: ['`AddConsole()` output has timestamps.'], criteria_rewritten: true })] };
  const cands = [{ id: 'c-1', issue: 'Servers upgraded past 11.0 log no `Timestamp`.', criteria: ['`AddSimpleConsole()` is used.'] }];
  const [e] = build(verified, cands, 'Opus 5.5');
  assert.match(e.body, /11\.0/);
  assert.match(e.body, /`Timestamp`/);
  assert.match(e.body, /AddConsole\(\)/);
  assert.doesNotMatch(e.body, /AddSimpleConsole/);
});

test('buildPairs refuses candidates that share an id instead of drafting from the wrong one', () => {
  const verified = { findings: [found({ issue: 'x' })] };
  const dup = [{ id: 'c-1', issue: 'first' }, { id: 'c-1', issue: 'second' }];
  assert.throws(() => buildPairs(verified, dup), /duplicate candidate id c-1/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, categoryOf, header, footer, formatComment, parseHeader, isOurs, stripHeader, styleIssues, followup, readModel, progress, isProgress, isStatusCat, catDesign, PROGRESS_STATES, statusOf } from '../comment.mjs';
import { DESIGN_KEYS } from '../cats.mjs';

const script = fileURLToPath(new URL('../comment.mjs', import.meta.url));
const FOOT = '\n\n_AI review · Opus 5.5_';

test('statusOf makes every severity but Info a change, and Info a note', () => {
  for (const s of ['High', 'Medium', 'Low', 'Low/nit']) assert.equal(statusOf(s), 'change');
  assert.equal(statusOf('Info'), 'note');
  assert.throws(() => statusOf('blocking'), /severity/);
});

test('categoryOf takes a category by its key or its name, in any case, and nothing else', () => {
  assert.deepEqual(categoryOf('naming'), ['🦝', 'Naming']);
  assert.deepEqual(categoryOf('Error handling'), ['🐦‍⬛', 'Error handling']);
  assert.deepEqual(categoryOf(' memory-management '), ['🐘', 'Memory management']);
  assert.equal(CATEGORIES.length, 20);
  for (const v of ['design-quality', 'commendation', 'pushback', '', undefined]) assert.equal(categoryOf(v), null, String(v));
});

test('header is the area icon, the area, the status and the title, with a plain review as the fallback', () => {
  assert.equal(header('change', ['🔒', 'Security'], 'Unmasked secret output'), '🔒 **Security | Must Fix — Unmasked secret output**');
  assert.equal(header('note', ['📄', 'Docs'], 'Scope creep'), '📄 **Docs | Note — Scope creep**');
  assert.equal(header('note'), '🔎 **Review | Note**');
  assert.equal(header('change', undefined, 'A *bold*\ntitle'), '🔎 **Review | Must Fix — A bold title**', 'markup or a line break would end the header early');
  assert.equal(footer('Opus 5.5'), '_AI review · Opus 5.5_');
});

const SECRET = {
  status: 'change', model: 'Opus 5.5', area: ['🔒', 'Security'], title: 'Unmasked secret output',
  issue: 'Secret output is not protected.', proof: 'A successful run with `"secret": true` and no capture flushes stdout unmasked.',
  impact: 'Credential disclosure in `test.log` and `runner.log`.',
  criteria: ['Secret output cannot reach logs unmasked.', 'Secret steps without captures are handled explicitly.'],
};

test('formatComment puts Claim, Evidence, Not confirmed, Risk and the acceptance criteria under the header, the AI footer last', () => {
  assert.equal(formatComment({ ...SECRET, unconfirmed: 'Whether the runner tees stdout.' }),
    '🔒 **Security | Must Fix — Unmasked secret output**\n\n**Claim:** Secret output is not protected.\n\n'
    + '**Evidence:** A successful run with `"secret": true` and no capture flushes stdout unmasked.\n\n'
    + '**Not confirmed:** Whether the runner tees stdout.\n\n'
    + '**Risk:** Credential disclosure in `test.log` and `runner.log`.\n\n'
    + '**Acceptance criteria:**\n\n- Secret output cannot reach logs unmasked.\n- Secret steps without captures are handled explicitly.' + FOOT);
});

test('formatComment leaves confidence, tokens and reviewer names out of the comment', () => {
  const body = formatComment({ ...SECRET, confidence: 'high', tokens: 42000 });
  assert.doesNotMatch(body, /confidence|tokens|🎯|🪙|🤖/);
});

test('formatComment drops the parts it has no text for', () => {
  assert.equal(formatComment({ status: 'change', model: 'm', title: 't', issue: 'i', proof: ' ', impact: 'b', criteria: ['  '] }),
    '🔎 **Review | Must Fix — t**\n\n**Claim:** i\n\n**Risk:** b\n\n_AI review · m_');
});

test('formatComment puts a multi-line part, such as quoted code, below its label', () => {
  const proof = 'This branch skips the mask:\n```cs\nif (capture == null) Flush();\n```';
  assert.equal(formatComment({ status: 'change', model: 'm', title: 't', issue: 'i', proof, impact: 'b', criteria: ['c'] }),
    `🔎 **Review | Must Fix — t**\n\n**Claim:** i\n\n**Evidence:**\n\n${proof}\n\n**Risk:** b\n\n**Acceptance criteria:**\n\n- c\n\n_AI review · m_`);
});

test('formatComment gives a note its claim alone when it has no evidence', () => {
  assert.equal(formatComment({ status: 'note', model: 'Opus 5.5', area: ['📄', 'Docs'], title: 'Scope creep', issue: 'The rename is outside the ticket.' }),
    '📄 **Docs | Note — Scope creep**\n\n**Claim:** The rename is outside the ticket.' + FOOT);
});

test('formatComment rejects an unknown status, the retired ones included', () => {
  assert.throws(() => formatComment({ status: 'advisory', model: 'Opus 5.5', issue: 'x' }), /status/);
  assert.throws(() => formatComment({ status: 'nit', model: 'Opus 5.5', issue: 'x' }), /status/);
});

test('parseHeader reads the current header with its footer, and stripHeader removes both', () => {
  const body = formatComment(SECRET);
  assert.deepEqual(parseHeader(body), { status: 'change', model: 'Opus 5.5', area: 'Security' });
  assert.ok(stripHeader(body).startsWith('**Claim:** Secret output is not protected.\n\n**Evidence:**'));
  assert.ok(stripHeader(body).endsWith('handled explicitly.'));
  assert.deepEqual(parseHeader('🔎 **Review | Note**\n\n**Claim:** x\n\n_AI review · m_'), { status: 'note', model: 'm', area: 'Review' });
});

test('a comment posted under the dot header is still ours, the old blocking verdict line included', () => {
  const body = '🔎 **Review · change needed**\n\n**Issue:** i\n\n**Impact:** b\n\n**Blocking:** yes\n\n_AI review · m_';
  assert.deepEqual(parseHeader(body), { status: 'change', model: 'm', area: 'Review' });
  assert.equal(stripHeader(body), '**Issue:** i\n\n**Impact:** b');
  assert.equal(stripHeader('🔎 **Review · note**\n\nScope creep.\n\n**Blocking:** no\n\n_AI review · m_'), 'Scope creep.');
  assert.deepEqual(parseHeader('🧪 **Tests · change needed**\n\n**Issue:** i\n\n_AI review · Opus 5.5_'), { status: 'change', model: 'Opus 5.5', area: 'Tests' });
});

test('a follow-up is ours by its opening words and footer, and keeps those words when stripped', () => {
  const still = followup('still-applies', { model: 'Opus 5.5', line: 9 });
  assert.deepEqual(parseHeader(still), { status: 'change', model: 'Opus 5.5', area: null });
  assert.equal(stripHeader(still), '**Still applies** at L9.');
  assert.equal(parseHeader(followup('disputed', { model: 'm', text: 'x' })).status, 'change');
  assert.equal(parseHeader(followup('needs-reply', { model: 'm', line: 3 })).status, 'change');
  assert.equal(stripHeader(followup('disputed', { model: 'm', text: 'x' })), '🐂 **Still a problem:** x');
  // Follow-ups posted before the animals opened with the bold words alone.
  assert.equal(isOurs('**Still a problem:** x\n\n_AI review · m_'), true);
  assert.equal(isOurs('**Still applies** here too, I think'), false, 'a human reply without our footer');
  // Follow-ups posted under the dot header before this layout.
  assert.equal(isOurs('🔵 **note**\n\nFixed in `abc12345`.\n\n_AI review · Opus 5.5_'), true);
});

test('a look-alike header without our footer is not ours', () => {
  assert.equal(isOurs('🔒 **Security | Must Fix — Leaked key**\n\nI think this leaks.'), false);
  assert.equal(isOurs('🧪 **Tests · change needed**\n\nI think this needs a test.'), false);
  assert.equal(isOurs('🟠 **change needed**\n\nplease fix'), false);
});

test('parseHeader still reads every older header: the robot one, retired statuses, and the bracket tag', () => {
  const robot = '🟠 **change needed** · 🤖 AI:Opus 5.5 · 🔎 correctness · 🎯 high confidence · 🪙 ~51k tokens\n\nbody';
  assert.deepEqual(parseHeader(robot), { status: 'change', model: 'Opus 5.5', area: null });
  assert.equal(stripHeader(robot), 'body');
  assert.deepEqual(parseHeader('🔵 **note** · 🤖 AI:Opus 5.5\n\nbody'), { status: 'note', model: 'Opus 5.5', area: null });
  assert.deepEqual(parseHeader('🟡 **suggestion** · 🤖 AI:Opus 5.5 · 🪙 ~51k tokens\n\nbody'), { status: 'suggestion', model: 'Opus 5.5', area: null });
  assert.deepEqual(parseHeader('🟠 **blocking** · 🤖 AI:Opus 5.5 · 🔎 ticket-fit\n\nbody'), { status: 'blocking', model: 'Opus 5.5', area: null });
  assert.deepEqual(parseHeader('**nit** · AI:Opus 5.5\n\nbody'), { status: 'nit', model: 'Opus 5.5', area: null });
  assert.deepEqual(parseHeader('[critical, AI:Opus 5.5] body'), { status: 'critical', model: 'Opus 5.5', area: null });
  assert.equal(parseHeader('`🟡 ADVISORY` `🟣 AI`\n\nbody'), null);
  assert.equal(isOurs('plain human comment'), false);
});

test('styleIssues flags a part over its word budget, counting a code span as one word', () => {
  const long = n => Array(n).fill('word').join(' ');
  const body = formatComment({ ...SECRET, issue: long(16), proof: '`a very long code span with many words in it` only' });
  assert.deepEqual(styleIssues(body), ['Claim is 16 words (budget 15)']);
  assert.deepEqual(styleIssues(formatComment({ ...SECRET, title: long(7) })), ['Title is 7 words (budget 6)']);
  assert.deepEqual(styleIssues(formatComment({ ...SECRET, criteria: [long(16), 'short'] })), ['Acceptance criterion is 16 words (budget 15)']);
  const quoted = formatComment({ ...SECRET, proof: `${long(40)}\n\`\`\`cs\nx();\n\`\`\`` });
  assert.deepEqual(styleIssues(quoted), [], 'a part below its label holds quoted code and is not counted');
});

test('styleIssues flags more than three acceptance criteria', () => {
  assert.deepEqual(styleIssues(formatComment({ ...SECRET, criteria: ['a', 'b', 'c', 'd'] })), ['4 acceptance criteria (at most 3)']);
});

test('styleIssues flags a parenthetical aside in prose but not parentheses inside code', () => {
  assert.deepEqual(styleIssues('It breaks (or a `..` spelling does) here.'), ['parenthetical aside']);
  assert.deepEqual(styleIssues('Call `Find(path, cfg)` here.'), []);
});

test('styleIssues flags em dashes and chatbot phrases but ignores code spans', () => {
  assert.deepEqual(styleIssues('Use `a — b` here.'), []);
  const got = styleIssues('This could potentially break — hope this helps!');
  assert.ok(got.includes('em dash'));
  assert.ok(got.includes('"hope this helps"'));
  assert.ok(got.includes('"could potentially"'));
});

test('followup builds the still-applies and needs-reply replies as one sentence and the footer, and no agreement replies', () => {
  for (const kind of ['fixed', 'conceded']) assert.throws(() => followup(kind, { model: 'm' }), /unknown followup/);
  assert.equal(followup('still-applies', { model: 'Opus 5.5', line: 130 }), '**Still applies** at L130.' + FOOT);
  assert.equal(followup('needs-reply', { model: 'Opus 5.5', line: 7 }),
    "🦆 **Still applies** at L7. If you're leaving it as it is, reply here with why and resolve it again." + FOOT);
});

test('readModel takes the MODEL line from severity.md', () => {
  assert.match(readModel(), /^\S.*\S$/);
});

test('CLI followup prints a body ready to redirect into bb.mjs', () => {
  const out = execFileSync('node', [script, 'followup', 'still-applies', '42'], { encoding: 'utf8' });
  assert.match(out, /^\*\*Still applies\*\* at L42\.\n\n_AI review · .+_$/);
});

test('a disputed reply opens with the pushback ox and "Still a problem", text from stdin', () => {
  assert.equal(followup('disputed', { model: 'Opus 5.5', text: 'The import job calls it without the lock.' }),
    '🐂 **Still a problem:** The import job calls it without the lock.' + FOOT);
  assert.throws(() => followup('disputed', { model: 'm', text: '  ' }), /reply text/);
  const out = execFileSync('node', [script, 'followup', 'disputed'], { input: 'It still `throws` at L9.', encoding: 'utf8' });
  assert.match(out, /^🐂 \*\*Still a problem:\*\* It still `throws` at L9\.\n\n_AI review · .+_$/);
});

test('the status cat sits in a code block above the footer, one face and caption per state', () => {
  assert.equal(progress({ model: 'Opus 5.5' }),
    '```\n  /\\_/\\\n ( o_o )    Reviewing your PR...\n /     \\\n(___|___)~~~\n```' + FOOT);
  assert.match(progress({ model: 'm', state: 'waiting', design: 'pocket' }), /\n \( -   - \)   Waiting for changes\.\.\.\n=\(   \.   \)=\n/);
  assert.match(progress({ model: 'm', state: 'merged', design: 'mascot' }), /\| Purrfect\. All merged!    \|/);
  assert.equal(new Set(PROGRESS_STATES.map(state => progress({ model: 'm', state }))).size, PROGRESS_STATES.length);
  assert.throws(() => progress({ model: 'm', state: 'asleep' }), /unknown progress state "asleep"/);
  assert.throws(() => progress({ model: 'm', design: 'dog' }), /unknown cat design "dog"/);
});

test('catDesign names the design a posted cat was drawn from, and null for one it can\'t place', () => {
  for (const design of DESIGN_KEYS) assert.equal(catDesign(progress({ model: 'Opus 5.5', state: 'changes', design })), design);
  const retired = '```\n  /\\_/\\\n ( o_o )    REVIEWING YOUR PR...\n /     \\\n(___|___)~~~\n```' + FOOT;
  assert.equal(isStatusCat(retired), true);
  assert.equal(catDesign(retired), null);
  assert.equal(catDesign('not a cat'), null);
});

test('every status cat is recognised as the notice, the old notices too, and never as a finding', () => {
  for (const state of PROGRESS_STATES) {
    const body = progress({ model: 'Opus 5.5', state });
    assert.equal(isStatusCat(body), true, state);
    assert.equal(isProgress(body), true, state);
    assert.equal(isOurs(body), false, state);
  }
  const legacy = '⏳ **Review in progress**\n\nStarted.\n\n_AI review · m_';
  assert.equal(isStatusCat(legacy), false);
  assert.equal(isProgress(legacy), true);
  assert.equal(isProgress('⏳ **review in progress** · 🤖 AI:Opus 5.5\n\nStarted 2026-10-02 09:05 UTC+01:00.'), true);
  assert.equal(isProgress(formatComment({ status: 'note', model: 'Opus 5.5', issue: 'x' })), false);
});

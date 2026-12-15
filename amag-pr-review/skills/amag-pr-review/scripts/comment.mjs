#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { designOf, drawCat, STATES } from './cats.mjs';

const LABEL = { change: 'Must Fix', note: 'Note' };
// The header before titles: `<icon> **<Area> · change needed|note**`. Still ours when it carries our footer.
const DOT_LABEL = { change: 'change needed', note: 'note' };
export const STATUSES = Object.keys(LABEL);
export const CONFIDENCES = ['high', 'medium', 'low'];
export const SEVERITIES = ['High', 'Medium', 'Low', 'Low/nit', 'Info'];

// Every severity but Info asks the author for a change; how bad it is stays internal.
export function statusOf(severity) {
  if (!SEVERITIES.includes(severity)) throw new Error(`unknown severity "${severity}"`);
  return severity === 'Info' ? 'note' : 'change';
}

// Verify picks one per finding; its icon and name lead the header. A finding's key is its name in
// lower case with dashes for spaces.
export const CATEGORIES = [
  ['🦉', 'Correctness'], ['🦫', 'Design'], ['🐝', 'Architecture'], ['🦔', 'Security'], ['🐌', 'Performance'],
  ['🐈', 'Reliability'], ['🐙', 'Concurrency'], ['🐍', 'Complexity'], ['🦥', 'Maintainability'], ['🦑', 'Readability'],
  ['🐒', 'Testing'], ['🐘', 'Memory management'], ['🐦‍⬛', 'Error handling'], ['🦎', 'Compatibility'], ['🦜', 'Duplication'],
  ['🦕', 'Legacy'], ['🦚', 'Overengineering'], ['🐇', 'Resource consumption'], ['🦅', 'Observability'], ['🦝', 'Naming'],
];
const keyOf = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, '-');
export const CATEGORY_KEYS = CATEGORIES.map(([, name]) => keyOf(name));
export const categoryOf = v => CATEGORIES[CATEGORY_KEYS.indexOf(keyOf(v))] ?? null;
const NO_AREA = ['🔎', 'Review'];

// Comments posted before the two public statuses carry one of these and are still ours.
const OLD_STATUSES = ['critical', 'blocking', 'suggestion', 'nit', 'info'];
const S = [...Object.values(DOT_LABEL), ...OLD_STATUSES].join('|');
const fromLabel = token => [LABEL, DOT_LABEL].map(l => Object.keys(l).find(k => l[k] === token)).find(Boolean) ?? token;
// The posted header names no model: the footer does, and a header alone (a human's look-alike) isn't ours.
const HEAD_RE = new RegExp(`^\\s*\\S+ \\*\\*([^*|\\n]+?) \\| (${Object.values(LABEL).join('|')})(?: — [^*\\n]+?)?\\*\\*[ \\t]*(?:\\n|$)`);
const DOT_HEAD_RE = new RegExp(`^\\s*\\S+ \\*\\*(?:([^*·\\n]+?) · )?(${Object.values(DOT_LABEL).join('|')})\\*\\*[ \\t]*(?:\\n|$)`);
const headOf = s => s.match(HEAD_RE) ?? s.match(DOT_HEAD_RE);
// Comments posted before the verdict line was dropped end `**Blocking:** yes|no` above the footer.
const FOOTER_RE = /\n(?:[ \t]*\*\*Blocking:\*\* (?:yes|no)[ \t]*\n\s*)?[ \t]*_AI review · ([^_\n]+)_\s*$/;
// Headers posted before the footer existed; emoji, reviewer, confidence and token parts optional.
const OLD_HEADER_RE = new RegExp(`^\\s*(?:\\S+ )?\\*\\*(${S})\\*\\* · (?:🤖 )?AI:(.+?)(?: · 🔎 [^·\\n]+?)?(?: · 🎯 [^·\\n]+?)?(?: · 🪙 [^\\n]*)?\\s*(?:\\n|$)`);
// Comments posted before the header format; still ours, so incremental re-review keeps tracking them.
const LEGACY_RE = new RegExp(`^\\s*\\[(${OLD_STATUSES.join('|')}), AI:([^\\]]+)\\]`);

// A follow-up in one of our threads has no header: the opening words say what happened, after the
// pushback ox or the clarification duck. Follow-ups posted before the animals open with the words alone.
const PUSHBACK = '🐂';
const CLARIFY = '🦆';
const REPLY_STATUS = { 'Still applies': 'change', 'Still a problem:': 'change' };
const REPLY_RE = new RegExp(`^\\s*(?:(?:${PUSHBACK}|${CLARIFY}) )?\\*\\*(${Object.keys(REPLY_STATUS).join('|')})\\*\\*`);

export function header(status, area = NO_AREA, title = '') {
  const [icon, name] = area;
  // An asterisk or a line break in the title would close the bold header early.
  const t = String(title ?? '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  return `${icon} **${name} | ${LABEL[status]}${t ? ` — ${t}` : ''}**`;
}

export const footer = model => `_AI review · ${model}_`;

export function parseHeader(text) {
  const s = String(text ?? '');
  const f = s.match(FOOTER_RE);
  const h = f && headOf(s);
  if (h) return { status: fromLabel(h[2]), model: f[1].trim(), area: h[1] ?? null };
  const r = f && s.match(REPLY_RE);
  if (r) return { status: REPLY_STATUS[r[1]], model: f[1].trim(), area: null };
  const m = s.match(OLD_HEADER_RE) ?? s.match(LEGACY_RE);
  return m ? { status: fromLabel(m[1]), model: m[2].trim(), area: null } : null;
}

export const isOurs = text => parseHeader(text) !== null;

// A follow-up keeps its opening words: they're the message, not a header.
export function stripHeader(text) {
  const s = String(text ?? '');
  const h = FOOTER_RE.test(s) && headOf(s);
  if (h) return s.replace(h[0], '').replace(FOOTER_RE, '').trim();
  if (FOOTER_RE.test(s) && REPLY_RE.test(s)) return s.replace(FOOTER_RE, '').trim();
  return s.replace(OLD_HEADER_RE, '').replace(LEGACY_RE, '').trim();
}

export const criteriaOf = v => (Array.isArray(v) ? v : [v]).map(c => String(c ?? '').trim()).filter(Boolean);

export function formatComment({ status, model, area = NO_AREA, title = '', issue, proof = '', unconfirmed = '', impact = '', criteria = [] }) {
  if (!STATUSES.includes(status)) throw new Error(`unknown status "${status}"`);
  const text = v => String(v ?? '').trim();
  // A code block has to start its own line, so a multi-line part drops below its label.
  const parts = [['Claim', issue], ['Evidence', proof], ['Not confirmed', unconfirmed], ['Risk', impact]]
    .filter(([, v]) => text(v))
    .map(([label, v]) => (text(v).includes('\n') ? `**${label}:**\n\n${text(v)}` : `**${label}:** ${text(v)}`));
  const list = criteriaOf(criteria);
  if (list.length) parts.push(`**Acceptance criteria:**\n\n${list.map(c => `- ${c.replace(/\s*\n\s*/g, ' ')}`).join('\n')}`);
  // A blank line, not a trailing-space hard break: Bitbucket runs hard-broken lines into one paragraph.
  return `${header(status, area, title)}\n\n${parts.join('\n\n')}\n\n${footer(model)}`;
}

const PHRASES = [
  'let me know if', 'hope this helps', 'happy to', 'great catch', 'nice work', 'great job',
  'could potentially', 'might possibly', 'may potentially', "it's not just", 'it is worth noting',
  "it's worth noting", 'it looks like', 'in order to', 'additionally,', 'furthermore,',
  'moreover,', 'crucial', 'delve', 'leverage', 'robust', 'seamless',
];

// Word budgets per part (severity.md). A code span counts as one word; a part that drops below its label
// holds quoted code and isn't counted.
export const WORD_BUDGET = { Title: 6, Claim: 15, Evidence: 30, 'Not confirmed': 15, Risk: 20, 'Acceptance criterion': 15 };
export const MAX_CRITERIA = 3;
const words = s => s.replace(/`[^`]*`/g, 'CODE').split(/\s+/).filter(Boolean).length;

export function lengthIssues(text) {
  const found = [];
  const over = (label, s) => {
    const n = words(s);
    if (n > WORD_BUDGET[label]) found.push(`${label} is ${n} words (budget ${WORD_BUDGET[label]})`);
  };
  const title = String(text ?? '').match(HEAD_RE)?.[0].match(/ — (.+?)\*\*\s*$/);
  if (title) over('Title', title[1]);
  let criteria = 0;
  let inCriteria = false;
  for (const line of stripHeader(text).split(/\n/)) {
    if (/^\*\*Acceptance criteria:\*\*\s*$/.test(line)) { inCriteria = true; continue; }
    const m = line.match(/^\*\*(Claim|Evidence|Not confirmed|Risk):\*\* (.+?)\s*$/);
    if (m) { inCriteria = false; over(m[1], m[2]); continue; }
    const c = inCriteria && line.match(/^- (.+?)\s*$/);
    if (c) { criteria++; over('Acceptance criterion', c[1]); }
  }
  if (criteria > MAX_CRITERIA) found.push(`${criteria} acceptance criteria (at most ${MAX_CRITERIA})`);
  return found;
}

// Mechanical tells only; the verify agent does the judgement pass with the humanizer skill.
export function styleIssues(text) {
  const prose = stripHeader(text).replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ');
  const found = [];
  if (/—/.test(prose)) found.push('em dash');
  if (/\s–\s/.test(prose)) found.push('en dash used as a dash');
  if (/\([^)]*\s[^)]*\)/.test(prose)) found.push('parenthetical aside');
  const lower = prose.toLowerCase();
  for (const p of PHRASES) if (lower.includes(p)) found.push(`"${p}"`);
  return [...found, ...lengthIssues(text)];
}

export function readModel(severityFile = fileURLToPath(new URL('../references/severity.md', import.meta.url))) {
  const m = readFileSync(severityFile, 'utf8').match(/^MODEL = (.+)$/m);
  if (!m) throw new Error(`no "MODEL = ..." line in ${severityFile}`);
  return m[1].trim();
}

export function followup(kind, { model, line, text }) {
  // Agreeing (a fix that holds, a push-back we accept) is a silent resolve, so only disagreement is worded.
  const say = sentence => `${sentence}\n\n${footer(model)}`;
  if (kind === 'still-applies') return say(`**Still applies** at L${line}.`);
  if (kind === 'needs-reply') return say(`${CLARIFY} **Still applies** at L${line}. If you're leaving it as it is, reply here with why and resolve it again.`);
  if (kind === 'disputed') {
    const t = String(text ?? '').trim();
    if (!t) throw new Error('disputed needs the reply text on stdin');
    return say(`${PUSHBACK} **Still a problem:** ${t}`);
  }
  throw new Error(`unknown followup "${kind}"`);
}

// Not a finding: one comment per PR whose cat each review step edits, so it never needs a finding status.
// The other two forms are the notices that were deleted at cleanup; a crashed run may have left one behind.
const CAT_RE = /^\s*```\r?\n([\s\S]*?)\r?\n```\s*\n\s*_AI review · [^_\n]+_\s*$/;
const PROGRESS_RE = /^\s*⏳ \*\*Review in progress\*\*[ \t]*\n[\s\S]*\n[ \t]*_AI review · [^_\n]+_\s*$|^\s*⏳ \*\*review in progress\*\* · 🤖 AI:/;

export const PROGRESS_STATES = STATES;

// Bitbucket's markdown drops leading spaces outside a code block, which would flatten the cat.
export function progress({ model, state = 'reviewing', design = 'classic' }) {
  return ['```', ...drawCat(design, state), '```', '', footer(model)].join('\n');
}

export const isStatusCat = text => CAT_RE.test(String(text ?? ''));
export const catDesign = text => {
  const m = String(text ?? '').match(CAT_RE);
  return m ? designOf(m[1].split(/\r?\n/)) : null;
};
export const isProgress = text => isStatusCat(text) || PROGRESS_RE.test(String(text ?? ''));

const invoked = process.argv[1] && resolve(process.argv[1]).toLowerCase();
if (invoked === fileURLToPath(import.meta.url).toLowerCase()) {
  const [cmd, kind, a] = process.argv.slice(2);
  const usage = 'usage: comment.mjs followup still-applies|needs-reply <line>'
    + ' | comment.mjs followup disputed   (reply text on stdin) | comment.mjs progress [<state> [<design>]]';
  const model = readModel();
  if (cmd === 'progress') {
    try { process.stdout.write(progress({ model, state: kind, design: a })); }
    catch (e) { console.error(`${e.message}\n${usage}`); process.exit(2); }
    process.exit(0);
  }
  if (cmd !== 'followup' || !kind) { console.error(usage); process.exit(2); }
  try {
    const text = kind === 'disputed' ? readFileSync(0, 'utf8') : undefined;
    process.stdout.write(followup(kind, { model, line: a, text }));
  } catch (e) { console.error(`${e.message}\n${usage}`); process.exit(2); }
}

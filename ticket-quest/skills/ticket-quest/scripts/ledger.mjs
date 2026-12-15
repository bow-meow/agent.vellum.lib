#!/usr/bin/env node
// The miss ledger: every bug found after ticket-quest called a stage done, with the skill version
// that missed it and the step that should have caught it. Local disk only, since rows hold claims
// about code. Fields, steps and the retro are in ../references/ledger.md.
//
//   node ledger.mjs version
//   node ledger.mjs add <row.json>                       a row, or an array of rows
//   node ledger.mjs import-review <ticketDir> --source <s> [--file review-findings.json]
//   node ledger.mjs backfill [--history C:\repos\agent.vellum.lib]   every saved review, as user-review
//   node ledger.mjs report [--ticket <KEY>] [--since <iso>] [--json]
//   node ledger.mjs action add <action.json> | action settle <id> <worked|no-effect|worse> "<note>"
//   [--root C:\repos\ticket-work]                         the ledger is <root>\_ledger\
//
// Exit codes: 0 ok; 1 bad arguments or an invalid row (stderr names the field); 2 I/O failure.
// The last stdout line is always a JSON summary.

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const TICKET_RE = /^[A-Z][A-Z0-9]+-\d+$/;
export const SOURCES = ['judge-r1', 'fix-review', 'judge-final', 'gate', 'human-pr', 'user-review', 'qa', 'self'];
export const ESCAPED = ['user-review', 'human-pr', 'qa'];
export const OUTCOMES = ['fixed', 'dismissed', 'waived', 'deferred', 'open'];
export const MISS_OUTCOMES = ['fixed', 'deferred', 'open'];
export const STEPS = ['scope', 'baseline', 'impact', 'test-plan', 'regression', 'engineer', 'verify', 'judge', 'gate', 'unknown'];

const SKILL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export class ExitError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export const ledgerDir = (root) => join(root, '_ledger');
const missesFile = (root) => join(ledgerDir(root), 'misses.jsonl');

// An installed plugin sits in a cache folder named after its commit; a checkout can ask git.
export function skillVersion(skillDir = SKILL_DIR) {
  const pluginDir = resolve(skillDir, '..', '..');
  if (/[\\/]plugins[\\/]cache[\\/]/i.test(pluginDir)) return basename(pluginDir);
  try {
    return execFileSync('git', ['-C', skillDir, 'rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch { return null; }
}

// Ticket dirs aren't always named in the key's case (sym-10146), so match case-insensitively.
export function ticketDirOf(root, ticket) {
  if (!existsSync(root)) return null;
  const name = readdirSync(root).find(d => d.toUpperCase() === ticket.toUpperCase());
  return name ? join(root, name) : null;
}

// The first line names the version that did the original work; a build-on adds its own below it.
export function versionIn(handoverFile) {
  if (!existsSync(handoverFile)) return null;
  return readFileSync(handoverFile, 'utf8').match(/^ticket-quest: ([0-9a-f]{7,40})\b/m)?.[1] ?? null;
}

export function handoverVersion(root, ticket) {
  const dir = ticketDirOf(root, ticket);
  return dir ? versionIn(join(dir, 'HANDOVER.md')) : null;
}

// A torn last line from a crash mid-append would otherwise swallow the next row written.
function appendLines(file, lines) {
  mkdirSync(dirname(file), { recursive: true });
  const torn = existsSync(file) && statSync(file).size > 0 && !readFileSync(file, 'utf8').endsWith('\n');
  appendFileSync(file, (torn ? '\n' : '') + lines.map(l => JSON.stringify(l) + '\n').join(''));
}

export function validateRow(row) {
  const errs = [];
  if (!TICKET_RE.test(row.ticket ?? '')) errs.push(`ticket: '${row.ticket}' is not a key like SYM-1234`);
  if (!SOURCES.includes(row.source)) errs.push(`source: '${row.source}' is not one of ${SOURCES.join(', ')}`);
  if (!OUTCOMES.includes(row.outcome)) errs.push(`outcome: '${row.outcome}' is not one of ${OUTCOMES.join(', ')}`);
  if (!STEPS.includes(row.step)) errs.push(`step: '${row.step}' is not one of ${STEPS.join(', ')}`);
  for (const f of ['ref', 'summary']) if (!row[f]) errs.push(`${f}: missing`);
  return errs;
}

export function readRows(file) {
  if (!existsSync(file)) return { rows: [], skipped: 0 };
  const rows = [];
  let skipped = 0;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch { skipped++; }
  }
  return { rows, skipped };
}

export const rowKey = (r) => `${r.ticket}|${r.source}|${r.ref}`;

export function latestByKey(rows) {
  const last = new Map();
  for (const r of rows) last.set(rowKey(r), r);
  return [...last.values()];
}

export function appendRows(root, rows) {
  const errs = rows.flatMap((r, i) => validateRow(r).map(e => (rows.length > 1 ? `row ${i}: ${e}` : e)));
  if (errs.length) throw new ExitError(1, errs.join('\n'));
  if (!rows.length) return 0;
  try {
    appendLines(missesFile(root), rows);
  } catch (e) {
    throw new ExitError(2, `cannot write ${missesFile(root)}: ${e.message}`);
  }
  return rows.length;
}

const STATE_TO_OUTCOME = { fixed: 'fixed', dismissed: 'dismissed', declined: 'dismissed', open: 'open' };

// A finding id (f1) restarts every review, so the review's time is part of the ref.
export function rowsFromReview(review, source, skillCommit, extra = {}) {
  return (review.findings ?? []).map(f => ({
    v: 1,
    ts: new Date().toISOString(),
    ticket: review.ticketKey,
    skillCommit,
    source,
    ref: `${review.reviewedAt}#${f.id}`,
    severity: f.severity ?? '',
    category: f.reviewers?.[0] ?? 'unknown',
    path: f.path ?? '',
    summary: (f.text ?? '').split('\n')[0].replace(/^\*\*(?:Claim|Issue):\*\*\s*/, '').trim().slice(0, 200),
    outcome: STATE_TO_OUTCOME[f.state] ?? 'open',
    reason: f.resolution ?? '',
    step: f.step ?? 'unknown',
    stepWhy: f.stepWhy ?? '',
    ...extra,
  }));
}

// Only rows whose key is new, or whose outcome or step moved, so a re-import adds nothing.
export function changedRows(root, rows) {
  const latest = new Map(latestByKey(readRows(missesFile(root)).rows).map(r => [rowKey(r), r]));
  return rows.filter(r => {
    const prev = latest.get(rowKey(r));
    return !prev || prev.outcome !== r.outcome || prev.step !== r.step;
  });
}

function importFile(root, file, source, skillCommitOf, extra) {
  const review = readJson(file);
  if (!TICKET_RE.test(review.ticketKey ?? '')) throw new ExitError(1, `${file}: ticketKey '${review.ticketKey}' is not a key like SYM-1234`);
  const rows = rowsFromReview(review, source, skillCommitOf(review), extra);
  const changed = changedRows(root, rows);
  appendRows(root, changed);
  return { imported: changed.length, unchanged: rows.length - changed.length };
}

export function commitAt(history, iso) {
  const t = Date.parse(iso);
  return history.find(h => Date.parse(h.date) <= t)?.commit ?? null;
}

function skillHistory(checkout) {
  let out;
  try {
    out = execFileSync('git', ['-C', checkout, 'log', '--format=%h|%cI', '--abbrev=12', '--', 'ticket-quest'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    throw new ExitError(1, `${checkout}: cannot read git history: ${String(e.stderr || e.message).trim()}`);
  }
  const history = out.trim().split('\n').filter(Boolean).map(l => {
    const [commit, date] = l.split('|');
    return { commit, date };
  });
  if (!history.length) throw new ExitError(1, `${checkout}: no commits touch ticket-quest/; pass --history <vellum checkout>`);
  return history;
}

function backfill(root, checkout) {
  const history = skillHistory(checkout);
  // A review older than every commit still came from the oldest version there is.
  const skillCommitOf = (review) => commitAt(history, review.reviewedAt) ?? history.at(-1).commit;
  const total = { tickets: 0, imported: 0, unchanged: 0 };
  for (const d of readdirSync(root, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith('_')) continue;
    const files = ['review-findings.prev.json', 'review-findings.json'].map(f => join(root, d.name, f)).filter(existsSync);
    if (!files.length) continue;
    total.tickets++;
    for (const f of files) {
      const r = importFile(root, f, 'user-review', skillCommitOf, { backfilled: true });
      total.imported += r.imported;
      total.unchanged += r.unchanged;
    }
  }
  return total;
}

export const ACTION_KINDS = ['scenario', 'gate-rule', 'static-rule', 'waiver'];
export const VERDICTS = ['worked', 'no-effect', 'worse'];
const actionsFile = (root) => join(ledgerDir(root), 'actions.jsonl');

// actions.jsonl holds an add row per action and settle rows after it; the last verdict wins.
export function mergeActions(lines) {
  const byId = new Map();
  for (const l of lines) {
    if (l.step) byId.set(l.id, { ...l, verdict: null });
    else if (byId.has(l.id)) byId.get(l.id).verdict = l.verdict;
  }
  return [...byId.values()];
}

const isMiss = (r) => MISS_OUTCOMES.includes(r.outcome);
const classKey = (r) => `${r.step}|${r.category}`;
const per = (n, d) => (d ? Math.round((n / d) * 100) / 100 : 0);

export function buildReport(allRows, actions, opts = {}) {
  const rows = latestByKey(allRows).filter(r => !opts.since || r.ts >= opts.since);
  const firstTs = new Map();
  for (const r of rows) if (!firstTs.has(r.ticket) || r.ts < firstTs.get(r.ticket)) firstTs.set(r.ticket, r.ts);
  const tickets = [...firstTs.keys()].sort();
  const misses = rows.filter(isMiss);

  const perTicket = tickets.filter(t => !opts.ticket || t === opts.ticket).map(t => {
    const mine = rows.filter(r => r.ticket === t);
    return {
      ticket: t,
      skillCommit: mine[0].skillCommit,
      escaped: mine.filter(r => isMiss(r) && ESCAPED.includes(r.source)).length,
      caught: mine.filter(r => isMiss(r) && !ESCAPED.includes(r.source)).length,
      noise: mine.filter(r => !isMiss(r)).length,
    };
  });

  const commits = [...new Set(rows.map(r => r.skillCommit))];
  const bySkillCommit = commits.map(c => {
    const mine = rows.filter(r => r.skillCommit === c);
    const n = new Set(mine.map(r => r.ticket)).size;
    return {
      skillCommit: c,
      tickets: n,
      escapedPerTicket: per(mine.filter(r => isMiss(r) && ESCAPED.includes(r.source)).length, n),
      caughtPerTicket: per(mine.filter(r => isMiss(r) && !ESCAPED.includes(r.source)).length, n),
    };
  });

  const classes = new Map();
  for (const r of misses) {
    const c = classes.get(classKey(r)) ?? { step: r.step, category: r.category, rows: [] };
    c.rows.push(r);
    classes.set(classKey(r), c);
  }
  const summarise = (c, rs) => ({ step: c.step, category: c.category, misses: rs.length, tickets: new Set(rs.map(r => r.ticket)).size });
  const byClass = [...classes.values()].map(c => summarise(c, c.rows)).sort((a, b) => b.misses - a.misses);

  const due = [...classes.values()].filter(c => c.step !== 'unknown').flatMap(c => {
    const last = actions.filter(a => classKey(a) === classKey(c)).map(a => a.ts).sort().at(-1);
    const since = c.rows.filter(r => !last || firstTs.get(r.ticket) > last);
    const s = summarise(c, since);
    return s.misses >= 3 && s.tickets >= 2 ? [s] : [];
  });

  const period = (ts, before) => tickets.filter(t => (firstTs.get(t) < ts) === before);
  const rate = (inPeriod, ts_) => per(inPeriod.filter(r => ts_.includes(r.ticket)).length, ts_.length);
  const actionRows = actions.map(a => {
    const cls = misses.filter(r => classKey(r) === classKey(a));
    const before = period(a.ts, true), after = period(a.ts, false);
    return {
      id: a.id, step: a.step, category: a.category, kind: a.kind, verdict: a.verdict ?? null,
      ratePerTicketBefore: rate(cls, before), ticketsBefore: before.length,
      ratePerTicketAfter: rate(cls, after), ticketsAfter: after.length,
    };
  });

  return { perTicket, bySkillCommit, byClass, due, actions: actionRows };
}

function table(title, rows, cols) {
  if (!rows.length) return `${title}: none\n`;
  const head = cols.join(' | ');
  return `${title}\n${head}\n${cols.map(() => '---').join(' | ')}\n${rows.map(r => cols.map(c => r[c]).join(' | ')).join('\n')}\n`;
}

function report(root, opts) {
  const { rows, skipped } = readRows(missesFile(root));
  const actions = mergeActions(readRows(actionsFile(root)).rows);
  const r = buildReport(rows, actions, opts);
  if (opts.json) return { ...r, skippedLines: skipped };
  if (opts.ticket) console.log(table(`Ticket ${opts.ticket}`, r.perTicket, ['ticket', 'skillCommit', 'escaped', 'caught', 'noise']));
  console.log(table('Due for an action', r.due, ['step', 'category', 'misses', 'tickets']));
  console.log(table('By skill version', r.bySkillCommit, ['skillCommit', 'tickets', 'escapedPerTicket', 'caughtPerTicket']));
  console.log(table('Actions', r.actions, ['id', 'step', 'category', 'kind', 'verdict', 'ratePerTicketBefore', 'ticketsBefore', 'ratePerTicketAfter', 'ticketsAfter']));
  if (skipped) console.log(`${skipped} unreadable line(s) in misses.jsonl were skipped.`);
  const sum = (k) => r.perTicket.reduce((n, t) => n + t[k], 0);
  return { tickets: r.perTicket.length, escaped: sum('escaped'), caught: sum('caught'), noise: sum('noise'), due: r.due.length, skippedLines: skipped };
}

function appendAction(root, line) {
  try {
    appendLines(actionsFile(root), [line]);
  } catch (e) {
    throw new ExitError(2, `cannot write ${actionsFile(root)}: ${e.message}`);
  }
}

function addAction(root, a) {
  const errs = [];
  if (!STEPS.includes(a.step) || a.step === 'unknown') errs.push(`step: '${a.step}' must be a known step`);
  if (!a.category) errs.push('category: missing');
  if (!ACTION_KINDS.includes(a.kind)) errs.push(`kind: '${a.kind}' is not one of ${ACTION_KINDS.join(', ')}`);
  if (!a.commit) errs.push('commit: missing (record an action once its change has landed)');
  if (errs.length) throw new ExitError(1, errs.join('\n'));
  const existing = mergeActions(readRows(actionsFile(root)).rows);
  const id = `a${existing.length + 1}`;
  appendAction(root, { v: 1, id, ts: new Date().toISOString(), step: a.step, category: a.category, kind: a.kind, commit: a.commit, note: a.note ?? '' });
  return { id };
}

function settleAction(root, id, verdict, note) {
  if (!VERDICTS.includes(verdict)) throw new ExitError(1, `verdict: '${verdict}' is not one of ${VERDICTS.join(', ')}`);
  if (!mergeActions(readRows(actionsFile(root)).rows).some(a => a.id === id)) throw new ExitError(1, `no action ${id}`);
  appendAction(root, { v: 1, id, ts: new Date().toISOString(), verdict, note: note ?? '' });
  return { id, verdict };
}

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) {
    throw new ExitError(existsSync(file) ? 1 : 2, `cannot read ${file}: ${e.message}`);
  }
}

function complete(root, row) {
  return {
    v: 1,
    ts: new Date().toISOString(),
    ...row,
    skillCommit: row.skillCommit ?? handoverVersion(root, row.ticket ?? '') ?? skillVersion(),
  };
}

export function parseArgs(argv) {
  const opts = { root: 'C:\\repos\\ticket-work', source: null, file: 'review-findings.json', history: 'C:\\repos\\agent.vellum.lib', positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new ExitError(1, `${a} needs a value`);
      return argv[++i];
    };
    if (a === '--root') opts.root = value();
    else if (a === '--source') opts.source = value();
    else if (a === '--file') opts.file = value();
    else if (a === '--history') opts.history = value();
    else if (a === '--ticket') opts.ticket = value();
    else if (a === '--since') opts.since = value();
    else if (a === '--json') opts.json = true;
    else if (a.startsWith('--')) throw new ExitError(1, `unknown flag ${a}`);
    else opts.positional.push(a);
  }
  return opts;
}

const COMMANDS = {
  version() {
    return { skillCommit: skillVersion() };
  },
  add(opts, [file]) {
    if (!file) throw new ExitError(1, 'usage: ledger.mjs add <row.json>');
    const content = readJson(file);
    const rows = (Array.isArray(content) ? content : [content]).map(r => complete(opts.root, r));
    return { added: appendRows(opts.root, rows) };
  },
  'import-review'(opts, [ticketDir]) {
    if (!ticketDir || !opts.source) throw new ExitError(1, 'usage: ledger.mjs import-review <ticketDir> --source <source> [--file <name>]');
    if (!SOURCES.includes(opts.source)) throw new ExitError(1, `source: '${opts.source}' is not one of ${SOURCES.join(', ')}`);
    const skillCommitOf = (review) =>
      versionIn(join(ticketDir, 'HANDOVER.md')) ?? handoverVersion(opts.root, review.ticketKey) ?? skillVersion();
    return importFile(opts.root, join(ticketDir, opts.file), opts.source, skillCommitOf, {});
  },
  backfill(opts) {
    return backfill(opts.root, opts.history);
  },
  report(opts) {
    return report(opts.root, opts);
  },
  action(opts, [sub, ...rest]) {
    if (sub === 'add' && rest[0]) return addAction(opts.root, readJson(rest[0]));
    if (sub === 'settle' && rest[0] && rest[1]) return settleAction(opts.root, rest[0], rest[1], rest[2]);
    throw new ExitError(1, 'usage: ledger.mjs action add <action.json> | action settle <id> <worked|no-effect|worse> "<note>"');
  },
};

export function main(argv) {
  let summary, code = 0;
  try {
    const opts = parseArgs(argv);
    const [cmd, ...rest] = opts.positional;
    if (!COMMANDS[cmd]) throw new ExitError(1, `usage: ledger.mjs <${Object.keys(COMMANDS).join('|')}> ... [--root <dir>]`);
    summary = { ok: true, ...COMMANDS[cmd](opts, rest) };
  } catch (e) {
    if (!(e instanceof ExitError)) throw e;
    code = e.code;
    console.error(`error: ${e.message}`);
    summary = { ok: false, code, error: e.message };
  }
  console.log(JSON.stringify(summary));
  return code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}

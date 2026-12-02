#!/usr/bin/env node
// The miss ledger: every bug found after ticket-quest called a stage done, with the skill version
// that missed it and the step that should have caught it. Local disk only, since rows hold claims
// about code. Fields, steps and the retro are in ../references/ledger.md.
//
//   node ledger.mjs version
//   node ledger.mjs add <row.json>                       a row, or an array of rows
//   node ledger.mjs import-review <ticketDir> --source <s> [--file review-findings.json]
//   node ledger.mjs backfill [--history C:\repos\agent.vellum.lib]   every saved review, as user-review
//   [--root C:\repos\ticket-work]                         the ledger is <root>\_ledger\
//
// Exit codes: 0 ok; 1 bad arguments or an invalid row (stderr names the field); 2 I/O failure.
// The last stdout line is always a JSON summary.

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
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

export function handoverVersion(root, ticket) {
  const dir = ticketDirOf(root, ticket);
  const file = dir && join(dir, 'HANDOVER.md');
  if (!file || !existsSync(file)) return null;
  return readFileSync(file, 'utf8').match(/^ticket-quest: (\S+)/m)?.[1] ?? null;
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
    mkdirSync(ledgerDir(root), { recursive: true });
    appendFileSync(missesFile(root), rows.map(r => JSON.stringify(r) + '\n').join(''));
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
    summary: (f.text ?? '').split('\n')[0].replace(/^\*\*Issue:\*\*\s*/, '').trim().slice(0, 200),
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
    const skillCommitOf = (review) => handoverVersion(opts.root, review.ticketKey) ?? skillVersion();
    return importFile(opts.root, join(ticketDir, opts.file), opts.source, skillCommitOf, {});
  },
  backfill(opts) {
    return backfill(opts.root, opts.history);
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

#!/usr/bin/env node
// The closing gate: checks a ticket dir instead of trusting the orchestrator's own reading of it.
// The rules and HANDOVER.md's line forms are in ../references/close-check.md.
//
//   node close-check.mjs plan <ticketDir>                       before the first engineer task
//   node close-check.mjs close <ticketDir> [--base <repoDir>=<ref>]...   the completion gate
//   [--root C:\repos\ticket-work] [--no-ledger]          close records a gate row per refusal unless --no-ledger
//
// Exit codes: 0 pass; 1 refused (each refusal printed); 2 bad arguments or I/O.
// The last stdout line is always a JSON summary.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { appendRows, changedRows, latestByKey, ledgerDir, readRows, skillVersion, versionIn } from './ledger.mjs';

const SKILL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export class ExitError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const REQ_RE = /^- \[(x|~| )\] (.*)$/;
const TEST_PLAN_RE = /^- (risk|no risk|regression): (.+?) — (.+)$/;
const STATE_RE = /^- state: .+$/;
const FILE_LINE_RE = /\S+\.[A-Za-z]{1,6}:\d+/;
const PROPERTY_RE = /^- property \((invariant|precondition|postcondition|liveness), (exhaustive|bounded|sampled)\): (.+?) — (.+); proof: (\S+)$/;
const CHECKABLE = [
  /`[^`]+`/,
  /\S+\.[A-Za-z]{1,6}:\d+/,
  /\b\d{8}-\d{6}\b/,
  /\b\d+\s*(?:\/|of)\s*\d+\b/,
  /\b\d+ passed\b/,
  /\b[0-9a-f]{7,40}\b/,
];

export const isCheckable = (s) => CHECKABLE.some(re => re.test(s ?? ''));

function parseRequirement(raw) {
  const m = raw.match(REQ_RE);
  if (!m) return null;
  const [, state, rest] = m;
  if (state === 'x') {
    const e = rest.match(/^(.*?) \(evidence: (.*)\)$/);
    return e ? { state, text: e[1], evidence: e[2].trim(), dropped: null, raw } : null;
  }
  if (state === '~') {
    const d = rest.match(/^(.*?) \(dropped: (.*)\)$/);
    return d ? { state, text: d[1], evidence: null, dropped: d[2].trim(), raw } : null;
  }
  return { state, text: rest.trim(), evidence: null, dropped: null, raw };
}

export function parseHandover(text) {
  const sections = {};
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    const h = line.match(/^## (.+)$/);
    if (h) {
      current = h[1].replace(/\s*\(.*$/, '').trim();
      sections[current] = [];
    } else if (current && line.trim()) {
      sections[current].push(line.trim());
    }
  }
  const requirements = (sections.Requirements ?? []).filter(l => l.startsWith('- [')).map(parseRequirement).filter(Boolean);
  return { key: text.match(/^# ([A-Z][A-Z0-9]+-\d+)/m)?.[1] ?? null, sections, requirements };
}

const refusal = (check, item, message, step) => ({ check, item, message, step });

export function checkPlan(h) {
  const out = [];
  const need = { Requirements: 'scope', 'Baseline and impact': 'baseline', 'Test plan': 'test-plan' };
  for (const [name, step] of Object.entries(need)) {
    if (!h.sections[name]?.length) out.push(refusal('plan', name, `missing section ${name}`, step));
  }
  for (const raw of h.sections.Requirements ?? []) {
    if (!parseRequirement(raw)) {
      out.push(refusal('plan', raw, `requirement not in a known form ([ ], [x] ... (evidence: ...), [~] ... (dropped: ...)): ${raw}`, 'scope'));
    }
  }
  const plan = h.sections['Test plan'];
  if (plan?.length) {
    for (const raw of plan.filter(l => !TEST_PLAN_RE.test(l) && !STATE_RE.test(l) && !PROPERTY_RE.test(l))) {
      const form = /^- property\b/.test(raw)
        ? 'property line needs "- property (<invariant|precondition|postcondition|liveness>, <exhaustive|bounded|sampled>): <sentence> — <test>; proof: proofs\\<name>.txt"'
        : 'test plan line needs "risk:", "no risk:", "regression:" or "state:", then " — " and a reason';
      out.push(refusal('plan', raw, `${form}: ${raw}`, 'test-plan'));
    }
    for (const raw of plan) {
      const m = raw.match(TEST_PLAN_RE);
      if (m?.[1] === 'risk' && !FILE_LINE_RE.test(m[3])) {
        out.push(refusal('plan', raw, `risk line's reason names no file.ext:line the change touches that could break it (none means no risk): ${raw}`, 'test-plan'));
      }
    }
    const regressions = plan.filter(l => l.match(TEST_PLAN_RE)?.[1] === 'regression');
    if (regressions.length !== 1) {
      out.push(refusal('plan', 'regression', `test plan needs exactly one "- regression: <path> — <what it asserts>" line (has ${regressions.length})`, 'regression'));
    }
  }
  return out;
}

const COUNT_RE = /\b(\d+)\s*(?:\/|of)\s*\d+\b|\b(\d+)\s*(?:tests?\s+|specs?\s+)?(?:pass(?:ed|es)?|passing|green|proved)\b/i;
const RUN_ID_RE = /\b\d{8}-\d{6}\b/;
const isZeroCount = (s) => {
  const m = (s ?? '').match(COUNT_RE);
  return !!m && Number(m[1] ?? m[2]) === 0;
};

export function checkProperties(h, ticketDir) {
  const out = [];
  const proofs = resolve(ticketDir, 'proofs');
  const plan = h.sections['Test plan'] ?? [];
  if (plan.some(l => STATE_RE.test(l)) && !plan.some(l => PROPERTY_RE.test(l))) {
    out.push(refusal('property', 'state', 'test plan names a state machine but has no property line for it (references/properties.md)', 'test-plan'));
  }
  for (const raw of plan) {
    const m = raw.match(PROPERTY_RE);
    if (!m) continue;
    const file = resolve(ticketDir, m[5].replace(/\\/g, '/'));
    const inside = file.startsWith(proofs + sep);
    const held = inside && existsSync(file) && statSync(file).isFile() && readFileSync(file, 'utf8').trim();
    if (!held) out.push(refusal('property', raw, `property has no saved proof under ${proofs}: ${m[5]}`, 'verify'));
  }
  return out;
}

export function checkRequirements(h) {
  return h.requirements.flatMap(r => {
    if (r.state === ' ') return [refusal('requirement', r.text, `not done: ${r.text}`, 'scope')];
    if (r.state === 'x' && (!isCheckable(r.evidence) || isZeroCount(r.evidence))) {
      return [refusal('requirement', r.text, `evidence names nothing checkable (a \`command\`, file:line, run id, non-zero count or commit): ${r.raw}`, 'scope')];
    }
    if (r.state === '~' && !r.dropped) return [refusal('requirement', r.text, `dropped with no reason: ${r.raw}`, 'scope')];
    return [];
  });
}

const PASS_RE = /\b(pass|passes|passed|green)\b/i;
const TEST_CONTEXT_RE = /\b(tests?|specs?|suite|proofs?|runs?|ran)\b/i;

// "Tests pass" over a filter that matched nothing reads the same as a real pass, so the count is required.
// A line is a test claim only when it names tests or carries a count: "passes [] through" is prose.
export function checkTestClaims(h) {
  return (h.sections['Changed and verified'] ?? []).flatMap(line => {
    if (!PASS_RE.test(line) || !(TEST_CONTEXT_RE.test(line) || COUNT_RE.test(line))) return [];
    if (isZeroCount(line)) return [refusal('test-count', line, `a pass over zero tests: ${line}`, 'verify')];
    if (COUNT_RE.test(line) || RUN_ID_RE.test(line)) return [];
    return [refusal('test-count', line, `a pass with no count (N passed of M) or run id: ${line}`, 'verify')];
  });
}

const TABLE_HEADER_RE = /^\|?\s*(path\s*\|\s*covers|[-:| ]+$)/i;

// A TAS run has a run id; a unit or integration row proves itself with its count.
export function checkRegression(h) {
  return (h.sections['Regression tests'] ?? []).filter(l => l.includes('|') && !TABLE_HEADER_RE.test(l)).flatMap(row => {
    if (/not run\s*[:—-]\s*\S/.test(row) || RUN_ID_RE.test(row)) return [];
    if (COUNT_RE.test(row) && !isZeroCount(row)) return [];
    return [refusal('regression', row, `regression row with no run id (or "not run: <why>"): ${row}`, 'regression')];
  });
}

const isBlocker = (f) => f.status === 'blocking' || f.severity === 'High';
const USER_DECISION_RE = /^(User decision|User:|Dismissed by the user)/i;

// A user decision has no artefact to point at, so the DECISIONS.md row quoting the user is its evidence.
export function checkFindings(review, decisions, prefix = '') {
  const decisionLines = (decisions ?? '').split(/\r?\n/);
  return (review?.findings ?? []).flatMap(f => {
    const why = f.resolution ?? '';
    const id = `${prefix}${f.id}`;
    const no = (message) => [refusal('finding', id, `${id}: ${message}`, 'judge')];
    if (!f.state || f.state === 'open') return no('still open: fix it, or dismiss or defer it with a reason');
    if (f.state === 'deferred') {
      if (isBlocker(f)) return no('a blocker cannot be deferred');
      return /cost/i.test(why) ? [] : no('deferred without naming its cost');
    }
    if (f.state === 'waived') return /waivers.json/.test(why) ? [] : no('waived without naming the waivers.json entry');
    // amag-pr-review's record-fix stores the fix's own diff on the finding: that is the evidence.
    if (f.state === 'fixed' && f.fix?.files?.length) return [];
    if (USER_DECISION_RE.test(why)) {
      const quoted = decisionLines.some(l => l.includes(f.id) && l.includes('"'));
      return quoted ? [] : no('a user decision needs a DECISIONS.md row with this id quoting the user');
    }
    return isCheckable(why) ? [] : no(`resolution names nothing checkable: ${why || '(none)'}`);
  });
}

function git(dir, args) {
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 });
  } catch (e) {
    throw new ExitError(2, `${dir}: git ${args[0]} failed: ${String(e.stderr || e.message).trim()}`);
  }
}

// ticket-quest never commits, so the diff is the working tree against the merge base, plus untracked files.
export function changedLines(worktree, base) {
  const mergeBase = git(worktree, ['merge-base', 'HEAD', base]).trim();
  const paths = new Set(git(worktree, ['diff', '--name-only', mergeBase]).split('\n').filter(Boolean));
  const added = [];
  let path = null;
  for (const raw of git(worktree, ['diff', '--unified=0', '--no-color', mergeBase]).split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (line.startsWith('+++ ')) path = line.startsWith('+++ b/') ? line.slice(6) : null;
    else if (path && line.startsWith('+')) added.push({ path, line: line.slice(1) });
  }
  for (const p of git(worktree, ['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean)) {
    paths.add(p);
    let bytes;
    try { bytes = readFileSync(join(worktree, p)); } catch (e) {
      throw new ExitError(2, `${worktree}: cannot read untracked ${p}: ${e.message}`);
    }
    // git's own binary test: a NUL byte in the first 8000 bytes.
    if (bytes.subarray(0, 8000).includes(0)) continue;
    for (const line of bytes.toString('utf8').split(/\r?\n/)) added.push({ path: p, line });
  }
  return { paths: [...paths], added };
}

function compile(pattern, source) {
  try { return new RegExp(pattern); } catch (e) {
    throw new ExitError(2, `${source}: bad pattern '${pattern}': ${e.message}`);
  }
}

export function checkLeftovers(changes, rules, waivers, repoName) {
  const refusals = [], localOnly = [], seen = new Set();
  const mine = waivers.filter(w => w.repo === repoName).map(w => ({ ...w, re: compile(w.pattern, 'waivers.json') }));
  for (const rule of rules) {
    const re = compile(rule.pattern, 'leftovers.json');
    const hits = rule.kind === 'path'
      ? changes.paths.filter(p => re.test(p)).map(p => ({ path: p, text: p }))
      : changes.added.filter(a => re.test(a.line)).map(a => ({ path: a.path, text: a.line }));
    for (const hit of hits) {
      const item = `${rule.id}: ${hit.path}`;
      if (seen.has(item)) continue;
      seen.add(item);
      const waiver = mine.find(w => w.re.test(hit.text));
      if (waiver?.localOnly) localOnly.push(`${repoName}: ${item} (${waiver.reason})`);
      else if (!waiver) refusals.push(refusal('leftover', item, `${repoName}: ${item} — ${rule.why}`, 'verify'));
    }
  }
  return { refusals, localOnly };
}

const readJsonList = (file) => readOptional(file, JSON.parse) ?? [];

function checkWorktrees(ticketDir, opts) {
  const repos = readdirSync(ticketDir, { withFileTypes: true })
    .filter(d => d.isDirectory() && existsSync(join(ticketDir, d.name, '.git'))).map(d => d.name);
  const missing = repos.filter(r => !opts.bases[r]);
  if (missing.length) throw new ExitError(2, `no --base for ${missing.join(', ')}: pass --base <repoDir>=<ref> per worktree`);
  const rules = readJsonList(join(SKILL_DIR, 'references', 'leftovers.json'));
  const waivers = readJsonList(join(opts.root, '_ledger', 'waivers.json'));
  const out = { refusals: [], localOnly: [] };
  for (const repo of repos) {
    const r = checkLeftovers(changedLines(join(ticketDir, repo), opts.bases[repo]), rules, waivers, repo);
    out.refusals.push(...r.refusals);
    out.localOnly.push(...r.localOnly);
  }
  return out;
}

export function gateRows(ticket, refusals, priorOpen, skillCommit) {
  const ts = new Date().toISOString();
  const base = { v: 1, ts, ticket, skillCommit, source: 'gate', severity: '', path: '', reason: '', stepWhy: '' };
  const refs = new Set();
  const rows = refusals.map(r => {
    const ref = `${r.check}:${r.item}`.slice(0, 160);
    refs.add(ref);
    return { ...base, ref, category: r.check, summary: r.message.slice(0, 200), outcome: 'open', step: r.step };
  });
  for (const p of priorOpen.filter(p => !refs.has(p.ref))) {
    rows.push({ ...p, ts, outcome: 'fixed', reason: 'close-check passed' });
  }
  return rows;
}

function recordGate(opts, ticketDir, key, refusals) {
  if (!key) throw new ExitError(2, `${ticketDir}: no ticket key in HANDOVER.md's "# <KEY>" heading or the dir name`);
  const prior = latestByKey(readRows(join(ledgerDir(opts.root), 'misses.jsonl')).rows)
    .filter(r => r.ticket === key && r.source === 'gate' && r.outcome === 'open');
  const skillCommit = versionIn(join(ticketDir, 'HANDOVER.md')) ?? skillVersion();
  try {
    appendRows(opts.root, changedRows(opts.root, gateRows(key, refusals, prior, skillCommit)));
  } catch (e) {
    throw new ExitError(2, `cannot record gate rows: ${e.message}`);
  }
}

export function parseArgs(argv) {
  const opts = { root: 'C:\\repos\\ticket-work', bases: {}, noLedger: false, positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      if (i + 1 >= argv.length) throw new ExitError(2, `${a} needs a value`);
      return argv[++i];
    };
    if (a === '--root') opts.root = value();
    else if (a === '--base') {
      const spec = value();
      const eq = spec.indexOf('=');
      if (eq < 1) throw new ExitError(2, `--base takes <repoDir>=<ref> (got '${spec}')`);
      opts.bases[spec.slice(0, eq)] = spec.slice(eq + 1);
    } else if (a === '--no-ledger') opts.noLedger = true;
    else if (a.startsWith('--')) throw new ExitError(2, `unknown flag ${a}`);
    else opts.positional.push(a);
  }
  return opts;
}

export function readHandover(ticketDir) {
  const file = join(ticketDir, 'HANDOVER.md');
  if (!existsSync(file)) throw new ExitError(2, `${ticketDir}: no HANDOVER.md`);
  const h = parseHandover(readFileSync(file, 'utf8'));
  return { ...h, key: h.key ?? basename(ticketDir).match(/^[A-Za-z][A-Za-z0-9]+-\d+/)?.[0]?.toUpperCase() ?? null };
}

function readOptional(file, parse) {
  if (!existsSync(file)) return null;
  try { return parse(readFileSync(file, 'utf8')); } catch (e) {
    throw new ExitError(2, `cannot read ${file}: ${e.message}`);
  }
}

function report(refusals) {
  for (const r of refusals) console.log(`REFUSED ${r.check}: ${r.message}`);
  console.log(refusals.length ? `${refusals.length} refusal(s): fix each at its cause.` : 'OK');
}

const COMMANDS = {
  plan(opts, [ticketDir]) {
    if (!ticketDir) throw new ExitError(2, 'usage: close-check.mjs plan <ticketDir>');
    const refusals = checkPlan(readHandover(ticketDir));
    report(refusals);
    return { refusals };
  },
  close(opts, [ticketDir]) {
    if (!ticketDir) throw new ExitError(2, 'usage: close-check.mjs close <ticketDir> [--base <repoDir>=<ref>]...');
    const h = readHandover(ticketDir);
    const review = readOptional(join(ticketDir, 'review-findings.json'), JSON.parse);
    // The judge loop's final pass moves round 1's findings to .prev.json; they must be decided too.
    const round1 = readOptional(join(ticketDir, 'review-findings.prev.json'), JSON.parse);
    const decisions = readOptional(join(ticketDir, 'DECISIONS.md'), s => s) ?? '';
    const worktrees = checkWorktrees(ticketDir, opts);
    const refusals = [...checkPlan(h), ...checkRequirements(h), ...checkTestClaims(h), ...checkRegression(h), ...checkProperties(h, ticketDir),
      ...checkFindings(round1, decisions, 'prev:'), ...checkFindings(review, decisions), ...worktrees.refusals];
    report(refusals);
    if (!review) console.log('NOTE: no review-findings.json in the ticket dir, so no findings were checked.');
    for (const l of worktrees.localOnly) console.log(`LOCAL ONLY, never commit: ${l}`);
    if (!opts.noLedger) recordGate(opts, ticketDir, h.key, refusals);
    return { refusals, localOnly: worktrees.localOnly };
  },
};

export function main(argv) {
  let summary, code = 0;
  try {
    const opts = parseArgs(argv);
    const [cmd, ...rest] = opts.positional;
    if (!COMMANDS[cmd]) throw new ExitError(2, `usage: close-check.mjs <${Object.keys(COMMANDS).join('|')}> <ticketDir> ...`);
    const { refusals, ...more } = COMMANDS[cmd](opts, rest);
    code = refusals.length ? 1 : 0;
    summary = { ok: code === 0, refusals: refusals.length, ...more };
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

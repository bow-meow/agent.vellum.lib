#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORY_KEYS, categoryOf, criteriaOf, formatComment, readModel, statusOf, stripHeader, styleIssues } from './comment.mjs';
import { confidenceOf, indexById } from './recheck.mjs';

const CERTAIN = /\b(will|always|never|must|cannot|can't|won't|guaranteed)\b/gi;
const HEDGE = /\b(might|may|could|possibly|perhaps|potentially|probably|likely|seems?)\b/gi;
const IDENT = /\b(?:[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+|[a-z]+[A-Z]\w*|[A-Z][a-z0-9]+[A-Z]\w*|[A-Za-z0-9]*_[A-Za-z0-9_]+|[A-Z]{2,}\d*)\b/g;

const count = (re, s) => (s.match(re) || []).length;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const present = (needle, hay) => new RegExp(`(^|[^\\w])${esc(needle)}([^\\w]|$)`).test(hay);

export function facts(text) {
  const body = stripHeader(text);
  const code = [...body.matchAll(/`([^`]+)`/g)].map(m => m[1]);
  const prose = body.replace(/`[^`]+`/g, ' ');
  return {
    code,
    idents: [...new Set(prose.match(IDENT) || [])],
    numbers: [...new Set(prose.match(/\b\d+(?:\.\d+)?\b/g) || [])],
  };
}

export function factCheck(original, rewritten) {
  const missing = [];
  const f = facts(original);
  const rest = stripHeader(rewritten);
  for (const c of f.code) if (!rest.includes('`' + c + '`')) missing.push(c);
  for (const x of f.idents) if (!present(x, rest)) missing.push(x);
  for (const x of f.numbers) if (!present(x, rest)) missing.push(x);
  const certaintyDropped = count(CERTAIN, original) > count(CERTAIN, rewritten) && count(HEDGE, rewritten) > count(HEDGE, original);
  return { ok: missing.length === 0 && !certaintyDropped, missing, certaintyDropped };
}

// A candidate from before acceptance criteria carries a `fix` string instead, and one older still a `comment`.
const side = ({ title, issue, comment, proof, impact, criteria, fix }) => {
  const [t, i, p, m] = [title, issue ?? comment, proof, impact].map(v => String(v ?? '').trim());
  const c = criteriaOf(criteria ?? fix ?? []);
  const claim = [t, i, p, m].filter(Boolean).join('\n');
  return { title: t, issue: i, proof: p, impact: m, criteria: c, claim, text: [claim, ...c].filter(Boolean).join('\n') };
};

export const postable = f => f.verdict === 'confirmed' && !!(f.issue || criteriaOf(f.criteria ?? []).length);

// The draft comes from the reviewer's own wording, not the verifier's copy of it, so a verifier that
// drops a fact from both draft and final is still caught. The severity is the verifier's: it re-grades.
export function buildPairs(verified, candidates) {
  const byId = indexById(candidates);
  return verified.findings
    .filter(postable)
    .map(f => {
      const src = (f.sources ?? []).map(id => byId.get(id)).find(Boolean);
      const final = side(f);
      const draft = src ? side(src) : final;
      const srcs = (f.sources ?? []).map(id => byId.get(id)).filter(Boolean);
      const { confidence, reason } = confidenceOf(f, srcs);
      const area = categoryOf(f.category);
      if (!f.category) throw new Error(`${f.id} has no category; pick one of ${CATEGORY_KEYS.join(', ')}`);
      if (!area) throw new Error(`${f.id} has unknown category "${f.category}"; pick one of ${CATEGORY_KEYS.join(', ')}`);
      if (!final.title) throw new Error(`${f.id} has no title for its header`);
      if (['High', 'Medium'].includes(f.severity) && !final.proof) throw new Error(`${f.id} is ${f.severity} with no evidence showing the failure`);
      if (statusOf(f.severity) === 'change' && !final.impact) throw new Error(`${f.id} asks for a change but has no impact saying what breaks`);
      if (statusOf(f.severity) === 'change' && !final.criteria.length) throw new Error(`${f.id} asks for a change but has no acceptance criteria`);
      // Recheck confirms or drops every low one, so one here means that step was skipped.
      if (confidence === 'low') throw new Error(`${f.id} is low confidence: run recheck to confirm or drop it before building`);
      if (confidence === 'medium' && !reason) throw new Error(`${f.id} is medium confidence with no confidence_reason saying what isn't confirmed`);
      return { id: f.id, area, status: statusOf(f.severity), confidence, confidenceReason: reason, unconfirmed: confidence === 'medium' ? reason : '',
        draft, final, criteriaRewritten: !!f.criteria_rewritten };
    });
}

const reviewerOf = candidateId => candidateId.replace(/-\d+$/, '');

// Per-finding cost isn't observable, so it's attributed: each reviewer's tokens split over the findings
// it contributed to, and everything else (verify, recheck, reviewers with no finding) split evenly over
// all findings. Every token lands on some finding, so the comments add up to the review's total.
export function estimateTokens(reviewersById, usage) {
  const ids = [...reviewersById.keys()];
  if (!usage || !ids.length) return new Map();
  const shares = new Map(ids.map(id => [id, 0]));
  let pool = 0;
  for (const [key, raw] of Object.entries(usage)) {
    const n = Number(raw) || 0;
    const owners = ids.filter(id => reviewersById.get(id).includes(key));
    if (!owners.length) { pool += n; continue; }
    for (const id of owners) shares.set(id, shares.get(id) + n / owners.length);
  }
  return new Map(ids.map(id => [id, Math.round(shares.get(id) + pool / ids.length)]));
}

export function build(verified, candidates, model, usage = null) {
  const sourcesById = new Map(verified.findings.map(f => [f.id, f.sources ?? []]));
  const pairs = buildPairs(verified, candidates);
  const reviewersById = new Map(pairs.map(({ id }) => [id, [...new Set(sourcesById.get(id).map(reviewerOf))]]));
  const tokensById = estimateTokens(reviewersById, usage);
  return pairs.map(({ id, area, status, confidence, confidenceReason, unconfirmed, draft, final, criteriaRewritten }) => {
    // Criteria verify corrected drop the wrong criteria's identifiers by design, so only the claim's facts
    // are held to the draft; falling back to the draft criteria would post the ones verify rejected.
    const r = criteriaRewritten ? factCheck(draft.claim, final.text) : factCheck(draft.text, final.text);
    const use = r.ok ? 'final' : 'draft';
    // A part the draft lacks (an older reviewer's) keeps verify's, which buildPairs already required.
    const keep = d => ({ ...d, title: d.title || final.title, proof: d.proof || final.proof, impact: d.impact || final.impact,
      criteria: d.criteria.length ? d.criteria : final.criteria });
    const chosen = r.ok ? final : criteriaRewritten ? { ...keep(draft), criteria: final.criteria } : keep(draft);
    const reviewers = reviewersById.get(id);
    const tokens = tokensById.get(id) ?? null;
    const { title, issue, proof, impact, criteria } = chosen;
    const body = formatComment({ status, model, area, title, issue, proof, unconfirmed, impact, criteria });
    return { id, status, use, tokens, reviewers, confidence, confidenceReason, missing: r.missing, certaintyDropped: r.certaintyDropped, style: styleIssues(body), body };
  });
}

const invoked = process.argv[1] && resolve(process.argv[1]).toLowerCase();
if (invoked === fileURLToPath(import.meta.url).toLowerCase()) {
  const args = process.argv.slice(2);
  const flag = name => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const outDir = flag('--out');
  const usageFile = flag('--usage');
  const [cmd, verifiedFile, ...candFiles] = args;
  if (cmd !== 'build' || !verifiedFile || !candFiles.length) {
    console.error('usage: factcheck.mjs build <verified.json> <cand-*.json...> [--out <dir>] [--usage <usage.json>]\n'
      + '  --out writes body-<id>.txt per finding; --usage ({"<reviewer>": tokens, "verify": tokens}) adds each finding\'s share of the total');
    process.exit(2);
  }
  const cands = candFiles.flatMap(f => JSON.parse(readFileSync(f, 'utf8')));
  const usage = usageFile ? JSON.parse(readFileSync(usageFile, 'utf8')) : null;
  let out;
  try { out = build(JSON.parse(readFileSync(verifiedFile, 'utf8')), cands, readModel(), usage); }
  catch (e) { console.error(`factcheck.mjs: ${e.message}`); process.exit(1); }
  if (outDir) for (const e of out) writeFileSync(join(outDir, `body-${e.id}.txt`), e.body);
  console.log(JSON.stringify(out, null, 2));
}

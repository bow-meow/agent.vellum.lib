#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { catDesign, isOurs, isProgress, isStatusCat } from './comment.mjs';

export function fingerprint(fileText, line) {
  const lines = fileText.split(/\r?\n/);
  if (!Number.isInteger(line) || line < 1 || line > lines.length) return null;
  const win = lines.slice(Math.max(0, line - 3), Math.min(lines.length, line + 2));
  const norm = win.map(l => l.replace(/\s+/g, ' ').trim()).join('\n');
  return createHash('sha256').update(norm).digest('hex').slice(0, 16);
}

// Finds where fingerprinted code sits now, so unchanged-but-moved code (new lines above it, or a
// rebase) still counts as unchanged. Nearest match to the old line wins.
export function locateFingerprint(fileText, fp, oldLine) {
  const count = fileText.split(/\r?\n/).length;
  let best = null;
  for (let line = 1; line <= count; line++) {
    if (fingerprint(fileText, line) !== fp) continue;
    if (best === null || Math.abs(line - oldLine) < Math.abs(best - oldLine)) best = line;
  }
  return best;
}

export const stateRoot =(env = process.env) => env.PR_REVIEW_ROOT || 'C:\\repos\\ai-review';
export const statePath = (ws, repo, pr, root = stateRoot()) => join(root, '.state', `${ws}-${repo}-PR${pr}.json`);

export function loadState(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

export function saveState(path, state) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path + '.tmp', JSON.stringify(state, null, 2));
  renameSync(path + '.tmp', path);
}

// Bitbucket's parent is the comment replied to, not the thread root, so a reply to a reply has to be walked up.
export function threadRoots(values) {
  const byId = new Map(values.map(c => [c.id, c]));
  const roots = new Map();
  const rootOf = c => {
    if (roots.has(c.id)) return roots.get(c.id);
    const p = c.parent?.id;
    const r = p == null ? c.id : byId.has(p) ? rootOf(byId.get(p)) : p;
    roots.set(c.id, r);
    return r;
  };
  values.forEach(rootOf);
  return roots;
}

export function splitComments(values, meAccountId, authorAccountId = null) {
  const ours = [], others = [], progress = [];
  let status = null, statusRaw = null;
  const roots = threadRoots(values);
  // Comment ids only grow, so a higher id in the same thread was posted after ours.
  const authorRepliesAfter = id => authorAccountId == null ? [] : values
    .filter(o => !o.deleted && o.user?.account_id === authorAccountId && o.id > id && roots.get(o.id) === roots.get(id))
    .map(o => ({ id: o.id, raw: o.content?.raw ?? '' }));
  for (const c of values) {
    if (c.deleted) continue;
    if (c.user?.account_id === meAccountId && !c.inline && isProgress(c.content?.raw)) {
      // The newest cat is the PR's status comment; any other notice is stale.
      if (isStatusCat(c.content?.raw) && (status == null || c.id > status)) {
        if (status != null) progress.push(status);
        [status, statusRaw] = [c.id, c.content.raw];
      }
      else progress.push(c.id);
      continue;
    }
    const inl = c.inline ?? null;
    const item = {
      id: c.id,
      parent: c.parent?.id ?? null,
      path: inl?.path ?? null,
      line: inl ? (inl.to ?? inl.from ?? null) : null,
      side: inl ? (inl.to != null ? 'new' : 'old') : null,
      author: c.user?.display_name ?? c.user?.nickname ?? 'unknown',
      raw: c.content?.raw ?? '',
      resolved: Boolean(c.resolution),
      resolvedBy: c.resolution?.user?.account_id ?? null,
      outdated: Boolean(inl?.outdated),
    };
    if (c.user?.account_id === meAccountId && isOurs(item.raw)) {
      const authorReplies = authorRepliesAfter(c.id);
      ours.push({ ...item, authorReplied: authorReplies.length > 0, authorReplies });
    } else others.push(item);
  }
  return { ours, others, progress, status, statusDesign: catDesign(statusRaw) };
}

function main([cmd, ...a]) {
  if (cmd === 'fingerprint' && a.length === 2) return { fingerprint: fingerprint(readFileSync(a[0], 'utf8'), Number(a[1])) };
  if (cmd === 'locate' && a.length === 3) {
    let text;
    try { text = readFileSync(a[0], 'utf8'); } catch { return { line: null }; }
    return { line: locateFingerprint(text, a[1], Number(a[2])) };
  }
  if (cmd === 'path' && a.length === 3) return { path: statePath(...a) };
  if (cmd === 'load' && a.length === 3) return loadState(statePath(...a));
  if (cmd === 'save' && a.length === 3) {
    const p = statePath(...a);
    saveState(p, JSON.parse(readFileSync(0, 'utf8')));
    return { saved: p };
  }
  if (cmd === 'split-comments' && (a.length === 3 || a.length === 4)) {
    const { values } = JSON.parse(readFileSync(a[0], 'utf8'));
    const me = JSON.parse(readFileSync(a[1], 'utf8')).account_id;
    const { ours, others, progress, status, statusDesign } = splitComments(values, me, a[3] ?? null);
    mkdirSync(a[2], { recursive: true });
    writeFileSync(join(a[2], 'comments-ours.json'), JSON.stringify(ours, null, 2));
    writeFileSync(join(a[2], 'comments-others.json'), JSON.stringify(others, null, 2));
    return { ours: ours.length, others: others.length, staleProgress: progress, status, statusDesign };
  }
  console.error('usage: state.mjs fingerprint <file> <line> | locate <file> <fingerprint> <oldLine> | path|load|save <ws> <repo> <pr> | split-comments <comments.json> <me.json> <out-dir> [author-account-id]');
  process.exit(2);
}

const invoked = process.argv[1] && resolve(process.argv[1]).toLowerCase();
if (invoked === fileURLToPath(import.meta.url).toLowerCase())
  console.log(JSON.stringify(main(process.argv.slice(2)), null, 2));

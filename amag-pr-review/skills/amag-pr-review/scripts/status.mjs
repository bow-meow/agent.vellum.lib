#!/usr/bin/env node
// The PR's cat comment: prepare.mjs posts it, later steps edit it to the state the review reached.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findAccountId, findCreds, makeClient } from './bb.mjs';
import { randomDesign } from './cats.mjs';
import { PROGRESS_STATES, progress, readModel } from './comment.mjs';
import { nativePath } from './env.mjs';

const readJson = (p, fallback) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return fallback; } };

export const loadStatus = w => readJson(join(w, 'progress.json'), null);
export const saveStatus = (w, s) => writeFileSync(join(w, 'progress.json'), JSON.stringify(s, null, 2));
export const scopeEmpty = w => readJson(join(w, 'scope.json'), {})?.empty === true;

const defaultBb = () => {
  const creds = findCreds();
  if (!creds) throw new Error('set BITBUCKET_USERNAME and BITBUCKET_PASSWORD (or configure the bitbucket MCP in ~/.claude.json)');
  return makeClient({ creds, accountId: findAccountId() });
};

// Never throws: the cat is decoration, so a failed edit is a note and the review carries on.
export async function setStatus(w, state, { bb = null, model = readModel } = {}) {
  if (!PROGRESS_STATES.includes(state)) return { skipped: `unknown state "${state}"` };
  const repos = readJson(join(w, 'repos.json'), null);
  if (repos?.mode !== 'pr' || repos.dryRun) return { skipped: repos?.mode === 'pr' ? 'dryRun' : 'not PR mode' };
  const cur = loadStatus(w);
  if (cur?.id == null) return { skipped: 'no status comment' };
  if (cur.state === state) return { id: cur.id, state, unchanged: true };
  const design = cur.design ?? randomDesign();
  try {
    const { ws, repo, id } = repos.pr;
    await (bb ?? defaultBb()).edit(ws, repo, id, cur.id, progress({ model: model(), state, design }));
    saveStatus(w, { id: cur.id, state, design });
    return { id: cur.id, state, from: cur.state };
  } catch (e) {
    return { id: cur.id, state: cur.state, note: `status comment not set to ${state}: ${String(e.message ?? e).split('\n')[0]}` };
  }
}

const invoked = process.argv[1] && resolve(process.argv[1]).toLowerCase();
if (invoked === fileURLToPath(import.meta.url).toLowerCase()) {
  const [wArg, state] = process.argv.slice(2);
  if (!wArg || !state) {
    console.error(`usage: status.mjs <W> <${PROGRESS_STATES.join('|')}>`);
    process.exit(2);
  }
  const w = nativePath(wArg);
  if (!existsSync(w)) { console.error(`status.mjs: no ${w}`); process.exit(1); }
  console.log(JSON.stringify(await setStatus(w, state), null, 2));
}

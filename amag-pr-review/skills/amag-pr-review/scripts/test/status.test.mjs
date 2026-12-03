import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scopeEmpty, setStatus } from '../status.mjs';

const work = (repos, progress) => {
  const w = mkdtempSync(join(tmpdir(), 'status-'));
  writeFileSync(join(w, 'repos.json'), JSON.stringify(repos));
  if (progress) writeFileSync(join(w, 'progress.json'), JSON.stringify(progress));
  return w;
};
const PR = { mode: 'pr', dryRun: false, pr: { ws: 'ws', repo: 'repo', id: 7 } };
const fakeBb = (fail = null) => {
  const log = [];
  return { log, edit: async (ws, repo, id, cid, body) => { log.push([ws, repo, id, cid, body]); if (fail) throw new Error(fail); } };
};
const opts = bb => ({ bb, model: () => 'Opus 5.5' });

test('setStatus edits the cat to the new state and records it', async () => {
  const w = work(PR, { id: 42, state: 'reviewing', design: 'pocket' });
  const bb = fakeBb();
  assert.deepEqual(await setStatus(w, 'issues', opts(bb)), { id: 42, state: 'issues', from: 'reviewing' });
  assert.deepEqual(bb.log.map(l => l.slice(0, 4)), [['ws', 'repo', 7, 42]]);
  assert.match(bb.log[0][4], /\( O   O \)   Found a few things![\s\S]*_AI review · Opus 5\.5_$/);
  assert.deepEqual(JSON.parse(readFileSync(join(w, 'progress.json'), 'utf8')), { id: 42, state: 'issues', design: 'pocket' });
  assert.equal((await setStatus(w, 'issues', opts(bb))).unchanged, true);
  assert.equal(bb.log.length, 1);
});

test('setStatus touches nothing on a dry run, in local mode, without a cat or for an unknown state', async () => {
  const bb = fakeBb();
  assert.equal((await setStatus(work({ ...PR, dryRun: true }, { id: 1, state: 'reviewing' }), 'approved', opts(bb))).skipped, 'dryRun');
  assert.equal((await setStatus(work({ mode: 'local' }, { id: 1, state: 'reviewing' }), 'approved', opts(bb))).skipped, 'not PR mode');
  assert.equal((await setStatus(work(PR), 'approved', opts(bb))).skipped, 'no status comment');
  assert.match((await setStatus(work(PR, { id: 1, state: 'reviewing' }), 'asleep', opts(bb))).skipped, /unknown state/);
  assert.equal(bb.log.length, 0);
});

test('setStatus turns a failed edit into a note and keeps the recorded state', async () => {
  const w = work(PR, { id: 42, state: 'reviewing' });
  const r = await setStatus(w, 'approved', opts(fakeBb('HTTP 500 x\nbody')));
  assert.deepEqual(r, { id: 42, state: 'reviewing', note: 'status comment not set to approved: HTTP 500 x' });
  assert.deepEqual(JSON.parse(readFileSync(join(w, 'progress.json'), 'utf8')), { id: 42, state: 'reviewing' });
});

test('scopeEmpty reads the re-review scope', () => {
  const w = work(PR);
  assert.equal(scopeEmpty(w), false);
  writeFileSync(join(w, 'scope.json'), JSON.stringify({ gone: false, empty: true }));
  assert.equal(scopeEmpty(w), true);
});

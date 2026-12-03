import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fingerprint, locateFingerprint, statePath, loadState, saveState, splitComments } from '../state.mjs';
import { progress } from '../comment.mjs';

const text = ['a', 'b', 'c', 'target', 'e', 'f', 'g'].join('\n');

test('fingerprint ignores whitespace and CRLF', () => {
  const spaced = ['a', 'b', '  c ', 'target\t', 'e', ' f', 'g'].join('\r\n');
  assert.equal(fingerprint(text, 4), fingerprint(spaced, 4));
});

test('fingerprint changes when the window changes', () => {
  assert.notEqual(fingerprint(text, 4), fingerprint(text.replace('\ne\n', '\nE!\n'), 4));
  assert.equal(fingerprint(text, 4), fingerprint(text.replace('a', 'zzz'), 4));
});

test('fingerprint is null out of range and clamps at file edges', () => {
  assert.equal(fingerprint(text, 0), null);
  assert.equal(fingerprint(text, 99), null);
  assert.equal(typeof fingerprint(text, 1), 'string');
});

test('state round-trips and missing state is null', () => {
  const root = mkdtempSync(join(tmpdir(), 'st-'));
  const p = statePath('ws', 'repo', 7, root);
  assert.equal(loadState(p), null);
  const s = { reviewedCommit: 'abc', reviewedAt: '2026-09-30T00:00:00Z', findings: [] };
  saveState(p, s);
  assert.deepEqual(loadState(p), s);
  assert.match(p, /[\\/]\.state[\\/]ws-repo-PR7\.json$/);
});

test('ours = my account AND the AI tag; deleted comments dropped', () => {
  const values = [
    { id: 1, user: { account_id: 'me', display_name: 'Me' }, content: { raw: '[blocking, AI:Opus 5.5] race here' }, inline: { path: 'a.cs', to: 5 } },
    { id: 2, user: { account_id: 'me', display_name: 'Me' }, content: { raw: 'my own manual note' }, inline: { path: 'a.cs', to: 6 } },
    { id: 3, user: { account_id: 'bob', display_name: 'Bob' }, content: { raw: '[nit, AI:Opus 5.5] copied?' }, parent: { id: 1 } },
    { id: 4, user: { account_id: 'bob', display_name: 'Bob' }, content: { raw: 'x' }, deleted: true },
    { id: 5, user: { account_id: 'me', display_name: 'Me' }, content: { raw: '[info, AI:Opus 5.5] old' }, inline: { path: 'b.cs', from: 9, outdated: true }, resolution: { type: 'comment_resolution', user: { account_id: 'author' } } },
    { id: 6, user: { account_id: 'me', display_name: 'Me' }, content: { raw: '**suggestion** · AI:Opus 5.5\n\nnew header' }, inline: { path: 'c.cs', to: 3 } },
  ];
  const { ours, others } = splitComments(values, 'me');
  assert.deepEqual(ours.map(c => c.id), [1, 5, 6]);
  assert.deepEqual(others.map(c => c.id), [2, 3]);
  assert.deepEqual(ours[1], { id: 5, parent: null, path: 'b.cs', line: 9, side: 'old', author: 'Me', raw: '[info, AI:Opus 5.5] old', resolved: true, resolvedBy: 'author', outdated: true, authorReplied: false, authorReplies: [] });
  assert.equal(ours[0].resolvedBy, null);
  assert.equal(others[1].parent, 1);
});

test('authorReplied is set when the PR author posted later anywhere in the thread, replies to replies included', () => {
  const me = { account_id: 'me', display_name: 'Me' };
  const author = { account_id: 'author', display_name: 'Author' };
  const values = [
    { id: 10, user: me, content: { raw: '🟠 **change needed** · 🤖 AI:Opus 5.5\n\nrename it' }, inline: { path: 'a.cs', to: 5 } },
    { id: 11, user: { account_id: 'bob' }, content: { raw: 'agree' }, parent: { id: 10 } },
    { id: 12, user: author, content: { raw: 'keeping it, matches the API name' }, parent: { id: 11 } },
    { id: 20, user: author, content: { raw: 'unrelated earlier thread' }, inline: { path: 'b.cs', to: 1 } },
    { id: 21, user: me, content: { raw: '🟠 **change needed** · 🤖 AI:Opus 5.5\n\nreply' }, parent: { id: 20 } },
    { id: 30, user: me, content: { raw: '🟠 **change needed** · 🤖 AI:Opus 5.5\n\nno answer' }, inline: { path: 'c.cs', to: 2 } },
    { id: 31, user: author, content: { raw: 'x' }, parent: { id: 30 }, deleted: true },
  ];
  const { ours } = splitComments(values, 'me', 'author');
  assert.deepEqual(ours.map(c => [c.id, c.authorReplied]), [[10, true], [21, false], [30, false]]);
  assert.deepEqual(splitComments(values, 'me').ours.map(c => c.authorReplied), [false, false, false]);
  assert.deepEqual(ours[0].authorReplies, [{ id: 12, raw: 'keeping it, matches the API name' }]);
});

test('locateFingerprint finds moved code, prefers the nearest match, and misses changed code', () => {
  const orig = ['a', 'b', 'c', 'target', 'e', 'f', 'g'].join('\n');
  const fp = fingerprint(orig, 4);
  const moved = ['x', 'y', 'a', 'b', 'c', 'target', 'e', 'f', 'g'].join('\n');
  assert.equal(locateFingerprint(moved, fp, 4), 6);
  assert.equal(locateFingerprint(moved.replace('target', 'changed'), fp, 4), null);
});

test('splitComments sets aside our in-progress notice instead of treating it as a finding or a human comment', () => {
  const notice = '⏳ **review in progress** · 🤖 AI:Opus 5.5\n\nStarted 2026-10-02 09:05 UTC+01:00. Findings will follow as inline comments.';
  const values = [
    { id: 1, user: { account_id: 'me' }, content: { raw: notice } },
    { id: 2, user: { account_id: 'other' }, content: { raw: notice } },
    { id: 3, user: { account_id: 'me' }, content: { raw: notice }, deleted: true },
  ];
  const { ours, others, progress } = splitComments(values, 'me');
  assert.deepEqual(progress, [1]);
  assert.deepEqual(ours, []);
  assert.deepEqual(others.map(c => c.id), [2]);
});

test('splitComments keeps our newest status cat as the status comment and lists the other notices as stale', () => {
  const cat = progress({ model: 'Opus 5.5', state: 'changes' });
  const legacy = '⏳ **Review in progress**\n\nStarted.\n\n_AI review · m_';
  const values = [
    { id: 4, user: { account_id: 'me' }, content: { raw: cat } },
    { id: 9, user: { account_id: 'me' }, content: { raw: cat } },
    { id: 6, user: { account_id: 'me' }, content: { raw: cat } },
    { id: 7, user: { account_id: 'me' }, content: { raw: legacy } },
    { id: 8, user: { account_id: 'other' }, content: { raw: cat } },
  ];
  const { progress: stale, status, others } = splitComments(values, 'me');
  assert.equal(status, 9);
  assert.deepEqual(stale.sort((a, b) => a - b), [4, 6, 7]);
  assert.deepEqual(others.map(c => c.id), [8]);
  assert.equal(splitComments([], 'me').status, null);
});

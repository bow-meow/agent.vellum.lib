import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DESIGN_KEYS, DESIGNS, designOf, drawCat, parseDesigns, randomDesign, STATES } from '../cats.mjs';

test('every design has eyes and one caption slot, and draws all states without a placeholder or a fence left', () => {
  assert.ok(DESIGN_KEYS.length > 50);
  for (const d of DESIGN_KEYS) {
    const text = DESIGNS[d].join('\n');
    assert.ok((text.match(/●/g) ?? []).length >= 2, `${d}: eyes`);
    assert.equal((text.match(/§/g) ?? []).length + (text.match(/¤+/g) ?? []).length, 1, `${d}: caption slot`);
    const drawn = STATES.map(s => drawCat(d, s).join('\n'));
    assert.equal(new Set(drawn).size, STATES.length, `${d}: states differ`);
    for (const art of drawn) {
      assert.doesNotMatch(art, /[●◡§¤]|```/, d);
      assert.ok(art.split('\n').every(l => l.length <= 50), `${d}: width`);
    }
  }
});

test('a boxed caption fills its field and keeps the box square', () => {
  for (const d of DESIGN_KEYS.filter(k => DESIGNS[k].some(l => l.includes('¤'))))
    for (const s of STATES) {
      const row = DESIGNS[d].findIndex(l => l.includes('¤'));
      assert.equal(drawCat(d, s)[row].length, DESIGNS[d][row].length, `${d} ${s}`);
    }
});

test('designOf recognises every drawn cat and nothing else', () => {
  for (const d of DESIGN_KEYS) for (const s of STATES) assert.equal(designOf(drawCat(d, s)), d);
  assert.equal(designOf(['  /\\_/\\', ' ( o_o )    REVIEWING YOUR PR...']), null);
});

test('parseDesigns skips the note, trims common indent and blank edges', () => {
  assert.deepEqual(parseDesigns('note\n== a\n\n    /\\\n   ( ● ● ) §\n\n== b\n x\n'), { a: [' /\\', '( ● ● ) §'], b: ['x'] });
});

test('randomDesign spans the whole list', () => {
  assert.equal(randomDesign(() => 0), DESIGN_KEYS[0]);
  assert.equal(randomDesign(() => 0.9999), DESIGN_KEYS.at(-1));
});

// The status cat's designs (cats.txt) and the face and caption each review state gives them.
import { readFileSync } from 'node:fs';

export const FACES = {
  reviewing: ['o', 'w', 'Reviewing your PR...'],
  again: ['O', 'w', "Let's take another look."],
  issues: ['O', 'o', 'Found a few things!'],
  changes: ['u', '~', 'A few changes, please.'],
  waiting: ['-', '.', 'Waiting for changes...'],
  approved: ['^', 'w', 'Looking purrfect!'],
  failed: ['@', 'o', 'Something went wrong.'],
  merged: ['*', 'w', 'Purrfect. All merged!'],
};
export const STATES = Object.keys(FACES);

export function parseDesigns(text) {
  const designs = {};
  let key = null;
  for (const line of text.split(/\r?\n/)) {
    const head = line.match(/^== (\S+)\s*$/);
    if (head) { key = head[1]; designs[key] = []; }
    else if (key) designs[key].push(line.trimEnd());
  }
  for (const [k, lines] of Object.entries(designs)) {
    while (lines.length && !lines[0]) lines.shift();
    while (lines.length && !lines.at(-1)) lines.pop();
    const indent = Math.min(...lines.filter(Boolean).map(l => l.match(/^ */)[0].length));
    designs[k] = lines.map(l => l.slice(indent));
  }
  return designs;
}

export const DESIGNS = parseDesigns(readFileSync(new URL('./cats.txt', import.meta.url), 'utf8'));
export const DESIGN_KEYS = Object.keys(DESIGNS);

export function drawCat(design, state) {
  const lines = DESIGNS[design];
  if (!lines) throw new Error(`unknown cat design "${design}"`);
  if (!FACES[state]) throw new Error(`unknown progress state "${state}"; one of ${STATES.join(', ')}`);
  const [eye, mouth, caption] = FACES[state];
  return lines.map(l => l
    .replaceAll('●', eye).replaceAll('◡', mouth)
    .replace(/¤+/, run => caption.padEnd(run.length))
    .replace('§', caption)
    .trimEnd());
}

export const randomDesign = (rand = Math.random) => DESIGN_KEYS[Math.floor(rand() * DESIGN_KEYS.length)];

// A cat drawn by an older design list, or edited by hand, matches nothing and gets a new design.
export function designOf(artLines) {
  const art = artLines.join('\n');
  return DESIGN_KEYS.find(d => STATES.some(s => drawCat(d, s).join('\n') === art)) ?? null;
}

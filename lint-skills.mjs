// Skill lint for every skill in every plugin. Usage: node lint-skills.mjs <plugin-name>...
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const LINK_RE = /\[[^\]]*\]\(([^)\s]+)\)/g;
const SCRIPT_RE = /(?:^|[\s`"'(])(?:\$S\/)?(scripts\/[\w./-]+?\.(?:mjs|cjs|js|ps1|sh|py))\b/g;
const REF_RE = /\b([a-z][a-z0-9-]*):([a-z][a-z0-9-]*)\b/g;

const walk = (dir) => !existsSync(dir) ? [] : readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

const withoutFences = (text) => text.replace(/^(```|~~~)[\s\S]*?^\1/gm, '');

function links(file) {
  const out = [];
  for (const [, target] of withoutFences(readFileSync(file, 'utf8')).matchAll(LINK_RE)) {
    if (/^(https?:|mailto:|#|<)/.test(target) || /^[A-Za-z]:[\\/]/.test(target) || target.startsWith('/')) continue;
    const path = decodeURI(target.split('#')[0]);
    if (path) out.push({ target, resolved: resolve(dirname(file), path) });
  }
  return out;
}

export function description(skillMd) {
  const fm = readFileSync(skillMd, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
  const lines = fm.split(/\r?\n/);
  const i = lines.findIndex(l => /^description:/.test(l));
  if (i < 0) return '';
  let value = lines[i].replace(/^description:\s*/, '');
  if (/^[>|][-+]?$/.test(value)) {
    const rest = [];
    for (const l of lines.slice(i + 1)) { if (!/^\s+\S/.test(l) && l.trim()) break; rest.push(l.trim()); }
    value = rest.join(' ').trim();
  }
  return value.replace(/^(['"])([\s\S]*)\1$/, '$2');
}

export function lintRepo(root, plugins) {
  const failures = [];
  const warnings = [];
  const rel = (p) => relative(root, p).split(sep).join('/');
  const known = new Set(plugins);

  for (const plugin of plugins) {
    const pluginDir = join(root, plugin);
    const docs = [...walk(join(pluginDir, 'skills')), ...walk(join(pluginDir, 'agents'))].filter(f => f.endsWith('.md'));

    for (const file of docs) {
      for (const l of links(file)) {
        if (!existsSync(l.resolved)) failures.push(`${rel(file)}: link to ${l.target} does not resolve`);
      }
      const text = withoutFences(readFileSync(file, 'utf8'));
      for (const [, name, item] of text.matchAll(REF_RE)) {
        if (!known.has(name)) continue;
        const isAgent = existsSync(join(root, name, 'agents', `${item}.md`));
        const isSkill = existsSync(join(root, name, 'skills', item, 'SKILL.md'));
        if (!isAgent && !isSkill) failures.push(`${rel(file)}: ${name}:${item} is not an agent or skill of ${name}`);
      }
    }

    for (const skillDir of walk(join(pluginDir, 'skills')).filter(f => f.endsWith(`${sep}SKILL.md`)).map(dirname)) {
      const skillMd = join(skillDir, 'SKILL.md');
      const skillDocs = walk(skillDir).filter(f => f.endsWith('.md'));
      for (const file of skillDocs) {
        for (const line of withoutFences(readFileSync(file, 'utf8')).split('\n')) {
          for (const [, script] of line.matchAll(SCRIPT_RE)) {
            if (existsSync(join(skillDir, script))) continue;
            const elsewhere = plugins.some(other => other !== plugin && line.includes(other) &&
              walk(join(root, other, 'skills')).some(f => f.split(sep).join('/').endsWith(`/${script}`)));
            if (!elsewhere) failures.push(`${rel(file)}: names ${script}, which does not exist in ${rel(skillDir)}`);
          }
        }
      }
      // Scripts load references by folder (join(dir, 'references', 'prompts', name)), so a path
      // mentioned anywhere in the skill, as text or as joined segments, counts as reached.
      const corpus = walk(skillDir).filter(f => /\.(md|mjs|cjs|js|ps1|sh|py)$/.test(f))
        .map(f => readFileSync(f, 'utf8')).join('\n').replace(/['"]\s*,\s*['"]/g, '/');

      const reached = new Set();
      const queue = [skillMd, ...walk(join(pluginDir, 'agents')).filter(f => f.endsWith('.md'))];
      while (queue.length) {
        const file = queue.shift();
        if (reached.has(file)) continue;
        reached.add(file);
        if (file.endsWith('.md') && existsSync(file)) for (const l of links(file)) if (existsSync(l.resolved) && statSync(l.resolved).isFile()) queue.push(l.resolved);
      }
      for (const ref of walk(join(skillDir, 'references'))) {
        const path = relative(skillDir, ref).split(sep).join('/');
        const folder = dirname(path);
        const sub = folder.replace(/^references\/?/, '');
        const named = corpus.includes(path) || corpus.includes(path.replace(/^references\//, '')) ||
          (sub !== '' && (corpus.includes(`${folder}/`) || new RegExp(`(?:['"\`]|references/)${sub.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`/]`).test(corpus)));
        if (!reached.has(ref) && !named) failures.push(`${rel(ref)}: orphan reference, nothing links to it from ${rel(skillMd)}`);
      }

      const desc = description(skillMd);
      if (desc.length > 1024) failures.push(`${rel(skillMd)}: description is ${desc.length} characters, over 1024`);
      if (!/Use when/.test(desc) || !/Triggers/.test(desc)) warnings.push(`${rel(skillMd)}: description lacks "Use when" or "Triggers"`);
    }
  }
  return { failures, warnings };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = fileURLToPath(new URL('.', import.meta.url));
  const { failures, warnings } = lintRepo(root, process.argv.slice(2));
  for (const w of warnings) console.log(`WARN ${w}`);
  for (const f of failures) console.error(`FAIL ${f}`);
  process.exit(failures.length ? 1 : 0);
}

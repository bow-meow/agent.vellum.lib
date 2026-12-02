// Skill lint for every skill in every plugin. Usage: node lint-skills.mjs <plugin-name>...
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// A path with a placeholder (references/<lang>.md) belongs in a code span, where it is not a link.
const LINK_RE = /\[[^\]]*\]\(([^)]*)\)/g;
const LINK_DEF_RE = /^ {0,3}\[[^\]]+\]:[ \t]*(\S+)/gm;
const SCRIPT_RE = /(?:^|[\s`"'(])(?:\$\{?([A-Z_]+)\}?\/)?(scripts\/[\w./-]+?\.(?:mjs|cjs|js|ps1|sh|py))\b/g;
const REF_RE = /\b([a-z][a-z0-9-]*):([a-z][a-z0-9-]*)\b/g;
// Shell variables the skills use for another plugin's installed skill directory.
export const SCRIPT_DIRS = { PRR: 'amag-pr-review', TQ: 'ticket-quest' };

const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const walk = (dir) => !existsSync(dir) ? [] : readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

const withoutFences = (text) => text.replace(/^[ \t]*(```|~~~)[\s\S]*?^[ \t]*\1/gm, '');

function links(file) {
  const out = [];
  const text = withoutFences(readFileSync(file, 'utf8')).replace(/(`+)[^`]*?\1/g, '');
  const targets = [...text.matchAll(LINK_RE), ...text.matchAll(LINK_DEF_RE)]
    .map(([, t]) => t.trim().replace(/\s+"[^"]*"$/, ''));
  for (const target of targets) {
    if (/^(https?:|mailto:|#|<)/.test(target) || /^[A-Za-z]:[\\/]/.test(target) || target.startsWith('/')) continue;
    if (/\s/.test(target)) { out.push({ target, problem: 'has a space; use %20 or <…>' }); continue; }
    let path;
    try { path = decodeURI(target.split('#')[0]); } catch { out.push({ target, problem: 'has a malformed % escape' }); continue; }
    if (path) out.push({ target, resolved: resolve(dirname(file), path) });
  }
  return out;
}

export function description(skillMd) {
  const fm = readFileSync(skillMd, 'utf8').replace(/^\uFEFF/, '').match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
  const lines = fm.split(/\r?\n/);
  const i = lines.findIndex(l => /^description:/.test(l));
  if (i < 0) return '';
  const first = lines[i].replace(/^description:\s*/, '');
  const rest = [];
  for (const l of lines.slice(i + 1)) { if (!/^\s+\S/.test(l) && l.trim()) break; rest.push(l.trim()); }
  if (/^[>|][-+0-9]*$/.test(first)) return rest.join(' ').trim();
  const value = [first, ...rest].join(' ').trim();
  if (/^"[\s\S]*"$/.test(value)) return value.slice(1, -1).replace(/\\(["\\])/g, '$1');
  if (/^'[\s\S]*'$/.test(value)) return value.slice(1, -1).replace(/''/g, "'");
  return value;
}

export function lintRepo(root, plugins, scriptDirs = SCRIPT_DIRS) {
  const failures = [];
  const warnings = [];
  const rel = (p) => relative(root, p).split(sep).join('/');
  const known = new Set(plugins);

  for (const plugin of plugins) {
    const pluginDir = join(root, plugin);
    const docs = [...walk(join(pluginDir, 'skills')), ...walk(join(pluginDir, 'agents'))].filter(f => f.endsWith('.md'));

    for (const file of docs) {
      for (const l of links(file)) {
        if (l.problem) failures.push(`${rel(file)}: link to ${l.target} ${l.problem}`);
        else if (!existsSync(l.resolved)) failures.push(`${rel(file)}: link to ${l.target} does not resolve`);
      }
      const text = withoutFences(readFileSync(file, 'utf8'));
      for (const m of text.matchAll(REF_RE)) {
        const [whole, name, item] = m;
        if (!known.has(name) || text[m.index + whole.length] === '/') continue;
        const isAgent = existsSync(join(root, name, 'agents', `${item}.md`));
        const isSkill = existsSync(join(root, name, 'skills', item, 'SKILL.md'));
        if (!isAgent && !isSkill) failures.push(`${rel(file)}: ${name}:${item} names no agent or skill of plugin ${name}`);
      }
    }

    const skillMds = walk(join(pluginDir, 'skills')).filter(f => f.endsWith(`${sep}SKILL.md`));
    const agentDocs = walk(join(pluginDir, 'agents')).filter(f => f.endsWith('.md'));
    const inPlugin = (name, script) => walk(join(root, name, 'skills')).some(f => f.split(sep).join('/').endsWith(`/${script}`));
    const scriptChecks = [
      ...skillMds.map(dirname).flatMap(dir => walk(dir).filter(f => f.endsWith('.md')).map(file => ({ file, dirs: [dir] }))),
      ...agentDocs.map(file => ({ file, dirs: skillMds.map(dirname) })),
    ];
    for (const { file, dirs } of scriptChecks) {
      for (const line of readFileSync(file, 'utf8').split('\n')) {
        for (const [, dirVar, script] of line.matchAll(SCRIPT_RE)) {
          const owner = scriptDirs[dirVar];
          if (owner) {
            if (known.has(owner) && !inPlugin(owner, script))
              failures.push(`${rel(file)}: names $${dirVar}/${script}, which does not exist in ${owner}`);
            continue;
          }
          if (dirs.some(dir => existsSync(join(dir, script)))) continue;
          const elsewhere = plugins.some(other => other !== plugin && line.includes(other) && inPlugin(other, script));
          if (!elsewhere) failures.push(`${rel(file)}: names ${script}, which does not exist in ${dirs.map(rel).join(' or ')}`);
        }
      }
    }

    for (const skillDir of skillMds.map(dirname)) {
      const skillMd = join(skillDir, 'SKILL.md');
      const reached = new Set();
      const queue = [skillMd, ...skillMds.filter(f => f !== skillMd), ...agentDocs];
      while (queue.length) {
        const file = queue.shift();
        if (reached.has(file)) continue;
        reached.add(file);
        if (!file.endsWith('.md') || !existsSync(file)) continue;
        for (const l of links(file)) if (l.resolved && existsSync(l.resolved) && statSync(l.resolved).isFile()) queue.push(l.resolved);
      }

      // Scripts load references by folder (join(dir, 'references', 'prompts', name), ref('languages', …)),
      // so a path named in a reached doc or a script, as text or as joined segments, counts as reached,
      // and a file reached that way can name others. Once a folder is named, every file in it is reached.
      const refs = walk(join(skillDir, 'references'));
      const sources = [...reached].filter(f => f.endsWith('.md') && existsSync(f))
        .concat(walk(skillDir).filter(f => /\.(mjs|cjs|js|ps1|sh|py)$/.test(f)));
      for (let grew = true; grew;) {
        grew = false;
        const corpus = sources.map(f => readFileSync(f, 'utf8')).join('\n').replace(/['"]\s*,\s*['"]/g, '/');
        for (const ref of refs.filter(r => !reached.has(r))) {
          const path = relative(skillDir, ref).split(sep).join('/');
          const sub = dirname(path).replace(/^references\/?/, '');
          const named = corpus.includes(path) || corpus.includes(path.replace(/^references\//, '')) ||
            (sub !== '' && new RegExp(`references/${esc(sub)}['"\`/]|\\bref\\(\\s*['"]${esc(sub)}['"]`).test(corpus));
          if (named) { reached.add(ref); if (ref.endsWith('.md')) sources.push(ref); grew = true; }
        }
      }
      for (const ref of refs) {
        if (!reached.has(ref)) failures.push(`${rel(ref)}: orphan reference, nothing links to it from ${rel(skillMd)}`);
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

// release.mjs: version and build numbers. site/version.json is the single source of truth:
//   { "version": "1.0.0", "build": 1, "date": "2026-12-07" }
// The app shows it (About page, home), the Android app uses version as versionName and build as versionCode,
// Docker images are tagged <version>, build-<build> and latest, and every release file name carries both.
//
//   node tools/release.mjs              show the current version and build
//   node tools/release.mjs patch        1.0.0 -> 1.0.1, build +1   (also: minor, major, or an exact 1.2.3)
//   node tools/release.mjs build        same version, build +1 (a rebuild)
// What changed goes in site/changelog.json first ({ version, date, changes: [...] }, newest at the top): the release
// notes on GitHub are built from it (release.yml), the Android update prompt reads them, and the app shows them once
// after updating. The script stops if the new version has no entry there.
// It also renames the service worker cache (sw.js VERSION = b<build>) so installed apps drop the old copy, and writes
// the module lists from the files in site/app: the <link rel="modulepreload"> block in index.html (every module main.js
// imports, fetched at once instead of one level at a time) and sw.js ENGINE (every module, for offline starts).
//   node tools/release.mjs modules   writes only those two lists (after adding or removing a module)
// Then commit, and push the tag it prints (git tag v1.0.1 && git push origin v1.0.1): GitHub builds the release.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const FILE = path.join(ROOT, 'site', 'version.json');
const SW = path.join(ROOT, 'site', 'sw.js');
const cur = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const arg = process.argv[2];

function syncModules() {
  const APP = path.join(ROOT, 'site', 'app');
  const all = fs.readdirSync(APP).filter(f => f.endsWith('.js')).sort();
  // modules main.js loads up front (static imports, followed through); import() ones (boxunit.js) load when needed
  const stat = new Set(), walk = f => { if (stat.has(f)) return; stat.add(f); for (const m of fs.readFileSync(path.join(APP, f), 'utf8').matchAll(/^import [^;]*? from '\.\/([\w-]+\.js)';/gm)) walk(m[1]); };
  walk('main.js');
  const html = path.join(ROOT, 'site', 'index.html');
  const links = [...stat].filter(f => f !== 'main.js').sort().map(f => `  <link rel="modulepreload" href="app/${f}">`).join('\n');
  const page = fs.readFileSync(html, 'utf8').replace(/  <!-- modules -->[\s\S]*?<!-- \/modules -->/, `  <!-- modules --> <!-- written by tools/release.mjs: fetched together instead of one import level at a time -->\n${links}\n  <!-- /modules -->`);
  if (!page.includes('<!-- modules -->')) throw new Error('index.html has no <!-- modules --> block');
  fs.writeFileSync(html, page);
  const sw = fs.readFileSync(SW, 'utf8').replace(/const ENGINE = \[[\s\S]*?\];/, `const ENGINE = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'app/app.css', ${all.map(f => `'app/${f}'`).join(', ')},\n  'games/index.json'];`);
  fs.writeFileSync(SW, sw);
  console.log(`modules: ${stat.size - 1} preloaded, ${all.length} in the service worker`);
}
if (arg === 'modules') { syncModules(); process.exit(0); }
if (!arg) { console.log(`v${cur.version} (build ${cur.build}, ${cur.date})`); process.exit(0); }

let [ma, mi, pa] = cur.version.split('.').map(Number);
let version;
if (arg === 'major') version = `${ma + 1}.0.0`;
else if (arg === 'minor') version = `${ma}.${mi + 1}.0`;
else if (arg === 'patch') version = `${ma}.${mi}.${pa + 1}`;
else if (arg === 'build') version = cur.version;
else if (/^\d+\.\d+\.\d+$/.test(arg)) version = arg;
else { console.error('usage: node tools/release.mjs [patch|minor|major|build|<x.y.z>]'); process.exit(1); }

const log = JSON.parse(fs.readFileSync(path.join(ROOT, 'site', 'changelog.json'), 'utf8'));
if (!log.find(x => x.version === version)?.changes?.length) {
  console.error(`site/changelog.json has no changes for v${version}: add { "version": "${version}", "date": "...", "changes": ["..."] } at the top first.`);
  process.exit(1);
}
const next = { version, build: cur.build + 1, date: new Date().toISOString().slice(0, 10) };
fs.writeFileSync(FILE, JSON.stringify(next) + '\n');
const sw = fs.readFileSync(SW, 'utf8').replace(/const VERSION = '[^']*';/, `const VERSION = 'b${next.build}';`);
fs.writeFileSync(SW, sw);
syncModules();
console.log(`v${next.version} (build ${next.build}, ${next.date})`);
console.log(`next: commit, then  git tag v${next.version} && git push origin v${next.version}`);

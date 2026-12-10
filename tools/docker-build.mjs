// docker-build.mjs: build the Docker image tagged with this version (site/version.json). No build numbers on anything
// published (owner's rule, 2026-12-09): they stay inside the app, where Android needs one.
//   node tools/docker-build.mjs     ->  ffbe-companion:<version>, ffbe-companion:latest
//   then: docker run -d --name ffbe-companion -p 8820:80 ffbe-companion:<version>
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const v = JSON.parse(fs.readFileSync(path.join(ROOT, 'site', 'version.json'), 'utf8'));
const tags = [v.version, 'latest'].flatMap(t => ['-t', `ffbe-companion:${t}`]);
console.log(`Building ffbe-companion v${v.version}`);
execFileSync('docker', ['build', '--build-arg', `VERSION=${v.version}`, ...tags, ROOT], { stdio: 'inherit' });
console.log(`Done: ffbe-companion:${v.version}, ffbe-companion:latest`);

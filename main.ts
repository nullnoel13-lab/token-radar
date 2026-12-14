// Token Radar — Node 22, standard library only.
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>), scores every rankable
// pre-token protocol with the comp-calibrated model in lib/model.ts, writes /output/board.json,
// writes /output/data.js for the dashboard, copies dashboard/ + screenshots/ to /output, and
// writes /output/dossier.json with the vendored make.fun library (byte-for-byte the scorer's copy).
// Local run: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../kit/token-radar-01-kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) { process.stderr.write(`token radar: no snapshot at ${inputFile}\n`); process.exit(2); }
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snap = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { rows, live, held, comps, counts } = buildRadar(snap);
const issue = boardIssue(rows, snap);
if (issue) { process.stderr.write(`token radar: board refused: ${issue}\n`); process.exit(1); }

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), JSON.stringify({ as_of: snap.as_of, source: snap.source, model: 'comp-calibrated-v2', counts, rows }) + '\n');
const data = { as_of: snap.as_of, source: snap.source, floor_usd: snap.floor_usd, counts, comps, rows, live, held };
writeFileSync(join(out, 'data.js'), `window.RADAR=${JSON.stringify(data)};\n`);

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name)); copied.push(name);
  }
  return copied;
}
copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) { process.stderr.write(`token radar: need 3 screenshots, found ${shots.length}\n`); process.exit(1); }

writeFileSync(join(out, 'dossier.json'), buildDossier(out, {
  text_max_bytes: 65536,
  screenshots: { max: 4, max_bytes: 524288 },
  dashboard: { max_files: 400, max_bytes: 4194304 },
}));
process.stdout.write(`token radar: ${counts.universe} protocols -> ${counts.board} ranked (${counts.watchlist} watchlist + ${counts.early} early), ${counts.live} live set aside as comps, ${counts.held} held for parent check\n`);
process.stdout.write(`token radar: wrote board.json, data.js, dashboard/, screenshots/ (${shots.length}) and dossier.json to ${out}\n`);

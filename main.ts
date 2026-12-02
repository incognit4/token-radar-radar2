// Token Radar, model radar-2.
//
// Entry point (Node 22, standard library only). The pipeline is deliberately
// small and linear, so the whole run can be read top to bottom:
//
//   1. Read the sealed snapshot (see lib/model.ts for its shape).
//   2. Score every rankable pre-token protocol with the sector-calibrated
//      model in lib/model.ts, producing the ranked board.
//   3. Refuse the board if the gate in lib/model.ts rejects it, instead of
//      writing a board the judge would refuse later.
//   4. Write board.json and data.js, copy the dashboard and the three
//      screenshots, and write dossier.json last, because the dossier is
//      rebuilt from the output directory and compared byte for byte.
//
// The dashboard is a static page with no framework and no network:
// dashboard/index.html, dashboard/app.css and dashboard/app.js read the
// data.js this program writes from the very same board, so the page and
// board.json can never disagree about a row.
//
// Running outside the grader's container:
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../kit/input/snapshot.json
//
// MAKEFUN_OUTPUT_DIR stands in for /output there. The snapshot argument is
// either the snapshot.json file itself or the directory that holds it.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

// The directory this file lives in: dashboard/ and screenshots/ are copied
// from here, never from the working directory.
const here = fileURLToPath(new URL('.', import.meta.url));

// ---------------------------------------------------------------------------
// Caps the dossier gate enforces.
// ---------------------------------------------------------------------------

// The dossier's text cap shapes its bytes; the screenshot caps refuse.
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };

// A screenshot name the gate accepts: letters, digits, '.', '_' and '-',
// one to 128 characters, starting with a letter, a digit or '_'.
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

// ---------------------------------------------------------------------------
// Small argument helpers.
// ---------------------------------------------------------------------------

// The value of `--name <value>` (or `--name=<value>`) out of argv, or the
// fallback when the flag is absent.
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

// ---------------------------------------------------------------------------
// Read the snapshot and score it.
// ---------------------------------------------------------------------------

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json')
  ? inputArg
  : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(
    `token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`,
  );
  process.exit(2);
}

// The output directory: an explicit --output flag first, then the
// MAKEFUN_OUTPUT_DIR environment variable, then the grader's /output.
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);

// Refuse a board the gate would refuse, loudly, before writing anything.
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Write the outputs.
// ---------------------------------------------------------------------------

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

// Copy one directory's regular files into `to`, skipping dotfiles, and
// return the names copied so the caller can check them.
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));

// The bounty asks for exactly three screenshots: the board, a detail view
// and a filtered view. Fewer than three is a broken entry, not a partial one.
if (shots.length < 3) {
  process.stderr.write(
    `token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`,
  );
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(
      `token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`,
    );
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output
// directory and compares the bytes, so nothing may change after this line.
writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: SCREENSHOT_CAPS,
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (3 files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);

/* Starfall entrypoint for the make.fun bounty
   "post-x-the-agent-builds-a-game-from-20261201-0800".

   All this program does is copy POST.json from the repository
   to the output directory, after checking it is a JSON object
   with a string `url`. Stdlib only, Node 22.

   Run locally:
     mkdir -p out && MAKEFUN_BOT_DIR=. MAKEFUN_OUTPUT_DIR=out node main.ts
   Then out/POST.json is byte for byte this directory's POST.json. */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoDir = process.env.MAKEFUN_BOT_DIR ?? dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const srcPath = join(repoDir, 'POST.json');
if (!existsSync(srcPath)) {
  console.error(`POST.json not found at ${srcPath}`);
  process.exit(1);
}
const raw = readFileSync(srcPath);

let parsed: unknown;
try {
  parsed = JSON.parse(raw.toString('utf8'));
} catch {
  console.error('POST.json is not valid JSON.');
  process.exit(1);
}

if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
  console.error('POST.json must be a JSON object, e.g. {"url": "https://x.com/<handle>/status/<id>"}.');
  process.exit(1);
}

const url = (parsed as Record<string, unknown>).url;
if (typeof url !== 'string' || url.length === 0) {
  console.error('POST.json must hold a non-empty string `url`.');
  process.exit(1);
}

if (url.includes('<handle>') || url.includes('<id>') || url.includes('placeholder')) {
  console.warn('Warning: POST.json still holds the placeholder URL — replace it with the real post address.');
}

mkdirSync(outDir, { recursive: true });
const destPath = join(outDir, 'POST.json');
writeFileSync(destPath, raw);
console.log(`Wrote ${destPath} (${raw.length} bytes).`);

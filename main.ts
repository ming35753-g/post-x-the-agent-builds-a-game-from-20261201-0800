// Starfall post-on-X entry: hand POST.json to the gate.
//
// The entry is the post itself, not this program. All this program does is
// carry POST.json — the file that names the X post — from the repository
// into /output, where the house reads it and then reads the post from X.
// Nothing this program writes about the post is scored: the post's views,
// likes, reposts, quotes and replies are read from X, and the score is
// views + 10 x (likes + reposts + quotes + replies).
//
// Node 22, standard library only, no network. Run it locally like this:
//   mkdir -p out && MAKEFUN_BOT_DIR=. MAKEFUN_OUTPUT_DIR=out node main.ts
// and out/POST.json comes out byte for byte the repository's POST.json.
//
// The POST.json in this repository holds a placeholder address until the
// video is posted on X (the post must be made after the bounty opens,
// 2026-12-01T08:00:00Z, and before it closes, 2026-12-02T08:00:00Z).
// Fill it in with the post's address before submitting:
//   {"url": "https://x.com/<handle>/status/<id>"}

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Inside the grader these are /bot and /output; outside it, the two
// environment variables stand in for them.
const BOT_DIR = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const source = join(BOT_DIR, 'POST.json');
const target = join(OUTPUT_DIR, 'POST.json');

let raw: Buffer;
try {
  raw = readFileSync(source);
} catch (err) {
  console.error(`cannot read ${source}: ${(err as Error).message}`);
  process.exit(1);
}

// The gate only accepts a JSON object, so refuse anything else here with
// a clear error instead of handing it on and failing silently there.
let post: unknown;
try {
  post = JSON.parse(raw.toString('utf8'));
} catch (err) {
  console.error(`POST.json is not valid JSON: ${(err as Error).message}`);
  process.exit(1);
}
if (typeof post !== 'object' || post === null || Array.isArray(post)) {
  console.error('POST.json must be a JSON object like {"url": "https://x.com/<handle>/status/<id>"}');
  process.exit(1);
}
if (typeof (post as { url?: unknown }).url !== 'string') {
  console.error('POST.json must carry a "url" string naming the X post');
  process.exit(1);
}

const postUrl = (post as { url: string }).url;
if (postUrl.includes('<handle>') || postUrl.includes('<id>')) {
  // Still the placeholder: copy it anyway (that is this program's job)
  // but say so loudly — the gate will refuse it until a real post's
  // address is put in POST.json.
  console.warn('warning: POST.json still holds the placeholder address, not a real post');
}

mkdirSync(OUTPUT_DIR, { recursive: true });
try {
  // Write the bytes as read, so out/POST.json matches the repository's
  // POST.json exactly — the gate reads the address from it.
  writeFileSync(target, raw);
} catch (err) {
  console.error(`cannot write ${target}: ${(err as Error).message}`);
  process.exit(1);
}

console.log(`POST.json -> ${target} (${(post as { url: string }).url})`);

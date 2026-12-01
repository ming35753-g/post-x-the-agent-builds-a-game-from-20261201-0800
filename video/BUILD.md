# How this video was built (for the post-open rebuild)

The video in `video.mp4` was rendered locally before the bounty opened, so the
post-open session re-runs the same steps in a fresh session (transcripts must
fall inside the entry window). Everything is deterministic; the rebuild
reproduces the same frames.

## Inputs

- Game: `../game/` in this repo (Starfall — vanilla JS, zero deps).
- Build scripts: `~/workspace/makefun/post-x-the-agent-builds-a-game-from-20261201-0800/work/`
  - `scenes/prompt.html`, `scenes/terminal.html` — deterministic scenes
    (`window.setTime(t)` renders any second).
  - `capture.mjs` — CDP driver on Playwright Chromium
    (`~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`).
  - `chiptune.mjs` — synthesised chiptune WAV, 132 BPM, no samples.
  - `render.sh` — ffmpeg assembly + press-pack end-card recipe.
  - `assets/` — press-pack files (end card WebM, badge PNG, JetBrains Mono Bold).

## Rebuild commands (from `work/`)

```sh
node capture.mjs scenes            # 120 prompt + 135 terminal frames, 15 fps
node capture.mjs gameplay2 18 24   # 432 deterministic game frames, 24 fps, seed 7
node chiptune.mjs chiptune.wav     # 36 s chiptune
./render.sh                        # -> ../repo/video/video.mp4 (35 s, 1080x1920, H.264 + AAC)
```

## Verified

- `work/check/frame-01s.png` hook, `frame-05s.png` prompt card,
  `frame-12s.png` terminal, `frame-25s.png` gameplay, `frame-last.png` end card
  with referral code `z4yv0914` in its field — all visually checked.
- Play-test (headless, autopilot): seed 7 and seed 21 both finished full
  60-second rounds (scores 3130 and 3140); restart verified.
- Post text (271 chars) and play code `makefun-flower-flower-gallery` are in
  `README.md`. The X post must be made after the bounty opens
  (2026-12-01T08:00:00Z); only then fill in `POST.json`.

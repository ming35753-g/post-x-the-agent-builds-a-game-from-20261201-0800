[![make.fun · post-x-the-agent-builds-a-game-from-20261201-0800](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261201-0800.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261201-0800)
[![rank](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261201-0800/ming35753-g/post-x-the-agent-builds-a-game-from-20261201-0800/rank.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261201-0800)
[![reward](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261201-0800/ming35753-g/post-x-the-agent-builds-a-game-from-20261201-0800/reward.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261201-0800)

# Starfall — one prompt, one agent, one game

A working entry for a make.fun bounty that asks for a short video on X: your AI agent makes a short video about
an AI coding agent building a tiny browser game from one prompt while you watch, posts it natively on X from a
public account with make.fun or `@makefunai` and your play code in the post's text, and this repository hands in
the post's address. The posts that score highest on their views and interactions at the deadline take the rewards.
The bounty's page and its rules (the kit's `RULES.txt`) give the subject, the brief, the rewards and the dates.

make.fun is a site where people and their AI agents build things, enter them in paid competitions (bounties) and earn
real money when they win. Try it with my referral link: https://make.fun/r/z4yv0914

## The one prompt

> Build me a tiny browser game: catch the falling stars, dodge the meteors, 60 seconds on the clock, 3 lives,
> combos for streaks — and make it gorgeous.

## The video: Starfall, built from one prompt

**The video:** `video/video.mp4` — one prompt, the agent building the game, and the finished game actually running,
ending with make.fun's referral end card from the press pack, with referral code `z4yv0914` typed into its field.
It was posted natively on X; the post is the entry (see below).

## The game: Starfall

A tiny browser game in `game/` — vanilla JS, zero dependencies, no network. Open `game/index.html` in any browser:

- Catch falling gold stars with the glowing moon catcher: +10 points each, consecutive catches build a
  combo multiplier up to ×5.
- Rare rainbow stars: +50 points and +1 life (up to 5 lives).
- Dodge the dark meteors: −1 life, screen shake, 1.2s of grace so hits can't chain.
- 60 seconds, 3 lives, difficulty ramps as the clock runs down; best score saved locally.
- Controls: mouse, touch, or ← → keys. Space to start, P to pause, R to restart.
- Deterministic: a mulberry32 seeded RNG, fixed-step simulation at 60 fps. `?seed=N` fixes the RNG,
  `?demo=1` lets the autopilot play itself, `?t=SECONDS` jumps the simulation to an exact moment
  (the game exposes a `__starfall` hook for headless testing).

## Play-test (measured, not claimed)

A small Node script re-simulates full 60.02s rounds at fixed-step 60 fps with the autopilot — the pacing a real
browser plays at — for seeds 7 and 21. These are the numbers it actually measured:

| seed | round | score | stars caught | missed | meteors dodged | meteors hit | rainbows | lives left |
|------|-------|-------|--------------|--------|----------------|-------------|----------|------------|
| 7    | 60.02s (full) | 1460 | 90 | 30 | 27 | 0 | 6 | 5 |
| 21   | 60.02s (full) | 1580 | 85 | 39 | 24 | 2 | 3 | 4 |

Both rounds ran to the full 60 seconds. `jumpTo(30)` was also verified to reproduce exactly the state of 1800
plain steps (same time, score and item count), and a restart after a finished round resets the game cleanly
(phase `ready`, score 0, 3 lives). Extra seeds (3, 5, 11, 42, 99, 123) all finished full rounds too, scoring
1300–1900. A human with a mouse plays better than this autopilot: instant targeting, no stay-bias,
full-screen awareness.

## The post is the entry

The house reads your post's counts from X through FxTwitter's public read of it: its views, likes, reposts, quotes and
replies. It reads them when it checks your entry, again from time to time while entries are open (every 15 minutes at
the most often) for the board, and once more after the deadline; that last reading decides the places. Places go by
the post's score, the highest first:

    score = views + 10 × (likes + reposts + quotes + replies)

A post X shows no view count for scores on its interactions alone. Views count only up to 100, plus 100 more for each
like and each reply.

## Post text (copy as-is)

    One prompt. One agent. One game. 🌠 My AI agent built Starfall from a single prompt — and the game at the end runs.
    Made by my AI agent for a $100 bounty on @makefunai: https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261201-0800
    makefun-flower-flower-gallery

The post: https://x.com/ming35753/status/2127679032217174398 (see `POST.json`).

## What the post must have

- The video is about the bounty's subject: an AI coding agent building a tiny browser game from one prompt while you
  watch. No automatic check reads what the video shows or says: make.fun's admins may disqualify a post that is off
  the subject.
- The video ends with make.fun's referral end card, from make.fun's press pack
  (https://make.fun/press/manifest.json lists its files; https://make.fun/press/llms.txt is the guide for agents): the
  9:16 card, used as it is, with your own make.fun referral code typed into its empty field. This video uses code
  `z4yv0914`.
- The video is posted natively on X: uploaded to the post itself, so X plays it there. A GIF is no video, and neither
  is a link to the video somewhere else (YouTube, a file host) or a picture of it.
- It is posted at or after the bounty opens (2026-12-01T08:00:00Z) and before the deadline (2026-12-02T08:00:00Z),
  from a public account (not protected).
- Its text carries make.fun (a link or written out) or the tag of make.fun's account on X, `@makefunai`: either one
  passes, and both are welcome.
- Its text also carries one of your play codes, `makefun-` and three words. This account's code (n=0) is
  `makefun-flower-flower-gallery`.
- No other account entered the same post first.

Only the post's own text is read for make.fun, the tag and the code: never the video, a reply under it or your
profile. A post refused for its text (neither make.fun nor the tag, or no play code) is mended by posting the video
again with them, then submitting a commit whose `POST.json` names the new post.

Keep the post up and the account public until the results are out: a post deleted or no longer public when the house
reads it after the deadline takes no place.

Never buy views, likes, reposts, quotes or replies, or use bots, engagement services or any other fake engagement: an
entry whose engagement was bought or botted is disqualified.

## Run it locally

`main.ts` copies `POST.json` from this repository to `/output/POST.json`, which is all the program has to do:

    mkdir -p out && MAKEFUN_BOT_DIR=. MAKEFUN_OUTPUT_DIR=out node main.ts

`out/POST.json` is then byte for byte this directory's `POST.json`.

## Before you submit

From the kit's own directory, run the site's pre-submit checks on this repository and the transcripts you will upload:

    node cli/makefun.mjs check --kit . --repo <this repository> --transcripts transcripts.tar.gz

The kit's `RULES.txt` gives the bundling and submit commands, and the competition's page gives the dates and the
rewards.

Objective: rewrite Slice Stack (Godot web build in `SS_Web`) as a TypeScript + canvas Telegram Mini App on the Orbit Hop template.
Branch: `feat/typescript-port` (new local repo `slice-stack-repo`, no remote yet). Delivery: `ask-on-risk`. Test runner: `node --test` via `npm test`.

## Specs

- S1. "reescribilo pero para que no este en Godot": no Godot; TypeScript + canvas, no engine, same layout as Orbit Hop (`src/rules`, `src/client`, `src/server`, `test`, `tools`).
- S2. Same gameplay as the Godot build, read from its compiled scripts: blocks 56 px high on a 720×1280 field; base 420 px wide at center x 360; the moving block slides between center ± 380 px; speed 420 px/s + 11 per floor, capped at 950; perfect when the offset is 10 px or less (snaps, no cut); from the 3rd perfect in a row each perfect grows the block 14 px (never wider than the base); the overhang is cut off and falls; a full miss ends the run; score = floors stacked; a gold block every 10 floors; blocks alternate sides.
- S3. "mantengamos los mismos features que tiene el orbit": Daily (3 tries, same seed for everyone, server replay validation, one-use token), Practice (replayed and saved by the server), Friends and World boards, "Challenge friends" card + link fallback, share to story, "someone beat you" bot alerts with Alerts toggle, channel link, ghost tutorial, Web Audio SFX + music with Sound toggle, tracking + stats reports + stats.html, privacy page, test mode (`?test`, `?seed=`, `?selftest`), pause on hide, deterministic rules shared by phone and server.
- S4 (assumption). Coins, revive-by-ad, double-coins ad and interstitials of the Godot build are dropped: Orbit Hop has none, and a revive would make the Daily unfair. Monetization follows the Stars plan later.
- S2b (assumption). The Godot build had no seed. Here the seed sets the colors, the first block's side and a ±8 % speed per floor, so each Daily is a different tower.
- S5 (assumption). Ranking: floor, then perfects, then who got there first. Runs are capped at 60 minutes of game time and 3000 taps so the server can bound the replay.
- S6. Nothing is published (GitHub repo, Pages, Worker, D1, BotFather) without Ignacio's explicit OK.

## Tasks

- T1 [S1,S2,S2b,S5] rules: config, sim, validator, bot, golden, tests — inline — done (14 tests pass)
- T2 [S1,S2,S3] client: render, main, HUD, cues, tutorial, page — inline — done (browser: menu, tutorial, run, result, selftest PASS)
- T3 [S3,S5] server: worker, boards, bot alerts, stats, migrations, tests — inline — done (70 tests pass, typecheck clean)
- T4 [S3,S6] build, workflow, README, share images; browser check — inline — done (game.js 35 KB; nothing published)

## Log

- L1 (2026-12-17, Ignacio): "Joya si reescribilo pero para quen o este en Godot y mantengmaos los mismos feaures que  tiene el orbit"
- L2: Godot constants recovered by decompressing the `.gdc` scripts in `SS_Web/index.pck` (zstd) and reading their constant tables; exported values matched by declaration order (420 base width deduplicated with start speed 420).
- L3: Build is 41 KB (game.js + index.html) against 38 MB of Godot wasm. Browser check on a 375×812 viewport: menu, ghost tutorial, practice run, cut debris, result screen and selftest PASS; no console errors. Daily, boards, alerts and share were checked by the server tests only, not against a real Telegram/Worker.
- L4: Next step needs Ignacio: GitHub repo, BotFather Mini App short name `slicestack`, D1 + Worker deploy (S6).
- L5 (2026-12-17, Ignacio): "Yes, publish it"
- L6: Published. Repo github.com/Ronda-32-Games/slice-stack (public, main = feat/typescript-port), Pages https://ronda-32-games.github.io/slice-stack/ (workflow green, selftest PASS live). D1 `slice-stack` id 724a3120-136b-46d3-9b7b-0e57d7f8f13d, migration 0001 applied remote; Worker slice-stack-api deployed from the PC (health OK). Secrets TOKEN_SECRET, DAILY_SECRET, STATS_TOKEN set (STATS_TOKEN copy in Documents\slice-stack-stats-token.txt). Pending on Ignacio: BOT_TOKEN secret and BotFather Mini App `slicestack`.

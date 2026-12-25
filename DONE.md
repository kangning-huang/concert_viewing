# 3DGS stage + performer: done

Branch `exp/stage-3dgs`, committed locally and **not pushed**. The stage and performer are now real-time
Gaussian splats, generated in code with no meshes and no bitmap textures. The original stage is one tap away.

## Splat counts

| Tier | Total | Performer | Additive light | Median / p95 frame, 贴脸 | Median / p95 frame, 黄金角 | Pixels |
|---|---|---|---|---|---|---|
| ultra | 120,000 | 6,000 | 3,502 | 14.7 / 16.4 ms | 13.3 / 15.4 ms | 2880×1800 |
| high | 80,000 | 5,000 | 2,385 | 8.9 / 11.3 ms | 7.7 / 9.6 ms | 2160×1350 |
| medium | 40,000 | 4,000 | 1,258 | 9.4 / 11.0 ms | 6.8 / 7.6 ms | 1800×1125 |
| low | 18,000 | 3,000 | 907 | 2.7 / 4.9 ms | 2.0 / 3.7 ms | 1440×900 |

Totals include the performer and light splats. Frame times: Apple M4, headless Chrome, 1440×900 window at
DPR 2, vsync off, waiting for the GPU each frame, about 40 frames per row. For comparison, the original stage
on ultra takes 23.9 ms at 黄金角. Sorting 110k splats takes about 0.7 ms (measured in Node).

## Bundle size

| | Before | After |
|---|---|---|
| Main JS | 1,208.41 kB (342.61 gzip) | 1,260.11 kB (362.71 gzip) |
| PostFx chunk | 18.92 kB (4.62 gzip) | 19.00 kB (4.65 gzip) |
| CSS | 6.17 kB (2.13 gzip) | 7.27 kB (2.34 gzip) |

## Features

- **Renderer:** custom GLSL anisotropic splats, drawn in three calls: sorted stage, unsorted additive light, sorted performer.
- **Stage:** LED monolith, oval deck and runway, canopy truss with rim lamps, towers, side screens, grass border, moving beams, haze, embers and confetti.
- **Show:** five looping LED scenes (万兽之王 title, ocean, fire, neon, burst), 12 s each. They also colour the deck, beams and stadium.
- **Performer:** stylised backlit figure with mic stand, rim light and aura, on a lit platform on the front runway.
- **HUD:** `3DGS 舞台` / `原版舞台` toggle, `Opus 5.6` badge, live splat count and FPS.
- **URL options:** `?stage=classic` opens the original stage. `?showtime=5|17|29|41|53` freezes the show on one scene.

## Checked on the production build

- TypeScript and Vite: no errors. Vite's existing "chunk larger than 500 kB" warning remains.
- Browser console: no errors or warnings in any run.
- Seat map: hotspot → 进入视角 → crossfade → 3D (desktop and phone size), and 选座图 back to the map (phone size).
- Stage toggle both ways, all four tiers, and the 鸟巢 venue.
- Sightlines: the tallest field splat reaches 1.19, under the existing 1.2 limit (measured to two sigma).
- `SharedStage.tsx`, `SeatMapStart.tsx` and `BowlPlaceholder.tsx` are unchanged.

## Screenshots (`preview-shots/`)

- `01-tielian-title.jpg`: 贴脸, ultra
- `02-huangjinjiao-ocean.jpg`: 黄金角, ultra
- `03-huangjinjiao-fire.jpg`: 黄金角, ultra
- `04-performer-closeup.jpg`: zoomed in from 全场, ultra
- `05-tielian-phone.jpg`: 贴脸 at phone size, high

## Worth knowing

- `PROMPTS.md` is empty (0 bytes) in this worktree. I used the 4,352-byte copy in the sibling `concert_viewing_stage_3dgs_astra` folder and opened nothing else there.
- `refs/` has 23 curated photos; the brief says 24.
- `refs/`, `BRIEF.md`, `PROMPTS.md` and `start-opus-3dgs.sh` are left uncommitted. `docs/DESIGN.md` says the original photos stay out of git, but `.gitignore` does not cover `refs/`.
- The performer is at human scale, so only about 40 px tall from 黄金角. The LED and side screens carry the close-up there.
- Stage dimensions follow the brief and `SharedStage`; they are not surveyed measurements.
- Not tested on a physical phone. Phone checks used an emulated screen size on the Mac's GPU.
- The original stage sometimes flashes white squares along its light beams on ultra. The build from before this work does the same, so I left it alone.

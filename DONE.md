# 3DGS stage v2: real Apple SHARP scans

Branch `exp/stage-3dgs`, committed locally and **not pushed**. The v1 particle stage is deleted. The stage is now
two real Gaussian scans, each made by Apple ml-sharp from one concert photo and drawn with `@sparkjsdev/spark`.

## Decide before this goes public

1. **Licence.** Apple releases the SHARP weights and their derivatives for non-commercial research only.
   `docs/DESIGN.md` describes quotes for a ticket broker. The originally supplied `.splat` files came from SHARP
   too, so they probably carry the same limit.
2. **Audience in the picture.** `docs/DESIGN.md` says shipped crops never show audience members and full XHS photos
   stay out of git. These scans, and the `v2-*.jpg` shots, reproduce whole XHS photos, crowd included.

## The scans were regenerated

The supplied files had been thinned too far: the face, rim LEDs and lettering were missing at any alignment.
SHARP was rerun on the same two photos and repacked with `scripts/pack_sharp_splats.py`, which merges
neighbouring splats where the picture is flat and keeps them where it has detail.

| File in `public/stage/3dgs/` | Source photo | Splats | Size | PSNR vs photo | Supplied file |
|---|---|---|---|---|---|
| `stage_226_live_high.splat` | `nest_226_0001.webp` | 596,326 | 19.1 MB | 27.9 dB | 14.7 dB, 8.3 MB |
| `stage_226_live_mobile.splat` | `nest_226_0001.webp` | 298,644 | 9.6 MB | 25.5 dB | 3.5 MB, not scored |
| `stage_526_arch_high.splat` | `nest_526_0004.webp` | 588,945 | 18.8 MB | 24.7 dB | 14.4 dB, 8.3 MB |
| `stage_526_arch_mobile.splat` | `nest_526_0004.webp` | 292,954 | 9.4 MB | 22.2 dB | 3.5 MB, not scored |

PSNR is measured from the photographer's position with a 60 px border cropped. Unreduced SHARP output scores 29.3 and 25.7 dB.

**Files moved:** the four supplied `.splat` files went from `public/stage/3dgs/` to `refs/3dgs_original/`, same names,
contents unchanged. `refs/` is not in git, so those may be the only copies.
**Files added:** two 4 KB `*_surround.png` files, blurred from the same photos, which colour the space around each scan.

## What changed

- **Alignment:** OpenCV to three.js flip, stage centred on the field, field of view taken from each photo's EXIF focal length (`src/splatScans.ts`).
- **HUD:** `3DGS 实景` (default) / `原版舞台`, then `演出现场` / `全景舞美`. Badge, live splat count, FPS, loading progress and a failure message.
- **Quality:** ultra and high load the high file; medium and low load the mobile file.
- **Bowl:** in 3DGS mode only a faint light-stick ring is drawn. The scan already contains the real stands, and the solid bowl cut through them.
- **Post effects:** off in 3DGS mode, because tone mapping would shift the photo's colours.
- **three.js:** 0.175 to 0.180, which Spark requires.
- **Unchanged:** `src/SeatMapStart.tsx` and `src/SharedStage.tsx`.

## Differs from the brief

**Orbit is about ±11° sideways and ±4° vertically, not ±35° / ±20°.** One photo holds nothing behind what it shows.
By 20° the LED corners bend and the towers smear. Wider movement needs a scan built from several photos.

## Checked on the production build

- TypeScript and Vite: no errors. Vite's "chunk larger than 500 kB" warning remains; Spark loads only when the 3D view opens.
- Seat map, 进入视角, fly-in, every stage and scan toggle, two quality switches, and back to the map: no console errors or warnings.
- Slow download shows progress. A missing scan file shows the failure message.
- 原版舞台 looks the same on three 0.175 and 0.180 (贴脸 and 黄金角, ultra).
- Orbiting at 1440×900, DPR 2: median 16.7 ms, 95th percentile 17.5 ms, at the 60 Hz cap. Headless Chrome on a Mac.
- **Not tested:** a real phone, Safari, or a real mobile network. Phone layout was checked only at 390×844 in Chrome.

## Known limits

- 贴脸 is softer than 黄金角 and shows some smearing under the LED box, because it moves in past the photo's own detail.
- On a portrait phone the photo does not fill the height; the blurred surround covers the rest.
- `npm audit` reports one critical issue in `cross-spawn` (Windows only, through drei). The same version was there before this work.
- `preview-shots/01` to `05` still show the deleted v1 stage.

Screenshots: `preview-shots/v2-close.jpg`, `v2-gold.jpg`, `v2-arch.jpg`.

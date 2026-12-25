import { seededRandom } from '../stageTextures'
import { KIND } from './glsl'
import { SplatBuffer, type Vec3 } from './SplatLayer'

/**
 * Stylised stage figure: silver hair, white shirt, silver shoulder armour, long
 * dark coat and a leaning mic stand, after the stage looks in nest_全集视角_0004,
 * _0005 and nest_718_0001. Deliberately faceless: it is a lit silhouette, not a
 * likeness. Local units are metres, feet at y = 0, facing +z.
 */
type Dab = {
  p: Vec3
  n: Vec3
  /** Long axis, orthogonal to n. */
  u: Vec3
  s: Vec3
  rgb: Vec3
  kind: number
  flex: number
  glint: boolean
  strand?: boolean
}

type Part = {
  a: Vec3
  b: Vec3
  ra: number
  rb: number
  /** Radius scale along x and z. */
  squash?: [number, number]
  rgb: Vec3
  kind?: number
  /** Flex weight at a and b. */
  flex?: [number, number]
  glint?: number
  /** Too thin to shade around: a single row of splats along the axis. */
  rod?: boolean
  /** Share of splats relative to surface area. */
  weight?: number
}

const SKIN: Vec3 = [0.72, 0.47, 0.35]
const TROUSERS: Vec3 = [0.05, 0.05, 0.065]
const COAT: Vec3 = [0.035, 0.035, 0.05]
const SHIRT: Vec3 = [0.82, 0.8, 0.78]
const ARMOUR: Vec3 = [0.42, 0.46, 0.54]
const HAIR: Vec3 = [0.86, 0.8, 0.68]
const BOOTS: Vec3 = [0.03, 0.03, 0.035]
const CHROME: Vec3 = [0.6, 0.62, 0.68]

const PARTS: Part[] = [
  // Legs, wide stance, trousers flaring over the boots
  { a: [-0.09, 0.95, 0], b: [-0.14, 0.51, 0.05], ra: 0.092, rb: 0.064, rgb: TROUSERS },
  { a: [-0.14, 0.51, 0.05], b: [-0.18, 0.1, 0.02], ra: 0.062, rb: 0.076, rgb: TROUSERS },
  { a: [0.09, 0.95, 0], b: [0.15, 0.51, 0.03], ra: 0.092, rb: 0.064, rgb: TROUSERS },
  { a: [0.15, 0.51, 0.03], b: [0.21, 0.1, -0.05], ra: 0.062, rb: 0.076, rgb: TROUSERS },
  { a: [-0.18, 0.05, -0.02], b: [-0.2, 0.045, 0.16], ra: 0.056, rb: 0.045, rgb: BOOTS },
  { a: [0.21, 0.05, -0.09], b: [0.26, 0.045, 0.08], ra: 0.056, rb: 0.045, rgb: BOOTS },
  // Torso: open white shirt inside a dark coat
  { a: [0, 0.94, 0], b: [0, 1.08, 0], ra: 0.145, rb: 0.13, squash: [1, 0.78], rgb: TROUSERS },
  { a: [0, 1.08, 0], b: [0.005, 1.4, -0.01], ra: 0.128, rb: 0.168, squash: [1, 0.72], rgb: SHIRT, weight: 1.3 },
  // Shoulder armour (nest_全集视角_0005)
  { a: [-0.13, 1.46, -0.01], b: [-0.23, 1.43, -0.01], ra: 0.07, rb: 0.088, rgb: ARMOUR, glint: 0.16, weight: 1.3 },
  { a: [0.13, 1.46, -0.01], b: [0.23, 1.43, -0.01], ra: 0.07, rb: 0.088, rgb: ARMOUR, glint: 0.16, weight: 1.3 },
  // Neck and head
  { a: [0, 1.47, 0], b: [0, 1.6, 0.02], ra: 0.052, rb: 0.05, rgb: SKIN },
  { a: [0, 1.655, 0.03], b: [0, 1.735, 0.015], ra: 0.074, rb: 0.088, squash: [0.92, 1.08], rgb: SKIN, weight: 1.4 },
  // Dark glasses, worn on this stage in nest_718_0001; they also stand in for a face
  { a: [-0.05, 1.705, 0.098], b: [-0.02, 1.7, 0.112], ra: 0.019, rb: 0.019, rgb: [0.004, 0.004, 0.006], weight: 4 },
  { a: [0.02, 1.7, 0.112], b: [0.05, 1.705, 0.098], ra: 0.019, rb: 0.019, rgb: [0.004, 0.004, 0.006], weight: 4 },
  // Right arm thrown out and up
  { a: [-0.23, 1.43, 0], b: [-0.46, 1.53, 0.05], ra: 0.056, rb: 0.046, rgb: COAT, kind: KIND.arm, flex: [0, 0.6], glint: 0.06 },
  { a: [-0.46, 1.53, 0.05], b: [-0.66, 1.73, 0.1], ra: 0.047, rb: 0.036, rgb: COAT, kind: KIND.arm, flex: [0.6, 1.3], glint: 0.06 },
  { a: [-0.67, 1.745, 0.1], b: [-0.745, 1.835, 0.12], ra: 0.033, rb: 0.018, rgb: SKIN, kind: KIND.arm, flex: [1.3, 1.6], weight: 1.6 },
  // Left arm folded in to the mic
  { a: [0.23, 1.43, 0], b: [0.3, 1.2, 0.11], ra: 0.056, rb: 0.047, rgb: COAT, glint: 0.06 },
  { a: [0.3, 1.2, 0.11], b: [0.09, 1.45, 0.21], ra: 0.047, rb: 0.035, rgb: COAT, glint: 0.06 },
  { a: [0.085, 1.455, 0.21], b: [0.035, 1.5, 0.2], ra: 0.038, rb: 0.03, rgb: SKIN, weight: 1.6 },
  // Mic and its leaning stand
  { a: [0.04, 1.475, 0.205], b: [0.012, 1.575, 0.165], ra: 0.016, rb: 0.018, rgb: CHROME, weight: 2.5 },
  { a: [0.01, 1.585, 0.16], b: [0.004, 1.61, 0.148], ra: 0.03, rb: 0.03, rgb: [0.3, 0.3, 0.34], weight: 2.5 },
  { a: [0.045, 1.46, 0.21], b: [0.22, 0.03, 0.44], ra: 0.009, rb: 0.011, rgb: CHROME, rod: true },
  { a: [0.06, 0.02, 0.44], b: [0.38, 0.02, 0.44], ra: 0.012, rb: 0.012, rgb: CHROME, rod: true },
  { a: [0.22, 0.02, 0.3], b: [0.22, 0.02, 0.58], ra: 0.012, rb: 0.012, rgb: CHROME, rod: true },
]

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
/** `v` with its component along unit `n` removed. */
const flatten = (v: Vec3, n: Vec3): Vec3 => {
  const d = dot(v, n)
  return unit([v[0] - n[0] * d, v[1] - n[1] * d, v[2] - n[2] * d])
}

const partArea = (part: Part) => Math.PI * (part.ra + part.rb) * (Math.hypot(...sub(part.b, part.a)) + part.ra + part.rb)

function insidePart(part: Part, p: Vec3) {
  const axis = sub(part.b, part.a)
  const t = Math.min(1, Math.max(0, dot(sub(p, part.a), axis) / dot(axis, axis)))
  const c = mix(part.a, part.b, t)
  const [sx, sz] = part.squash ?? [1, 1]
  const r = part.ra + (part.rb - part.ra) * t
  return Math.hypot((p[0] - c[0]) / sx, p[1] - c[1], (p[2] - c[2]) / sz) < r * 0.93
}

function limbDabs(part: Part, count: number, random: () => number, out: Dab[]) {
  const axis = unit(sub(part.b, part.a))
  if (part.rod) {
    const n = flatten([0, 0.6, 0.8], axis)
    const step = Math.hypot(...sub(part.b, part.a)) / count
    for (let i = 0; i < count; i += 1) {
      const p = mix(part.a, part.b, (i + 0.5) / count)
      out.push({ p, n, u: axis, s: [step * 0.7, part.ra * 0.7, part.ra * 0.7], rgb: part.rgb, kind: KIND.cloth, flex: 0, glint: false })
    }
    return
  }
  const e1 = unit(Math.abs(axis[1]) > 0.9 ? cross(axis, [0, 0, 1]) : cross(axis, [0, 1, 0]))
  const e2 = cross(axis, e1)
  const [sx, sz] = part.squash ?? [1, 1]
  const length = Math.hypot(...sub(part.b, part.a))
  // The capsule's caps are included by letting the axial coordinate run past both ends.
  const total = length + part.ra + part.rb
  const spacing = Math.sqrt(partArea(part) / count)
  for (let i = 0; i < count; i += 1) {
    const s = ((i + 0.5) / count) * total - part.ra
    const angle = i * 2.399963 + random() * 0.3
    const t = Math.min(1, Math.max(0, s / length))
    const cap = s < 0 ? s / part.ra : s > length ? (s - length) / part.rb : 0
    const ring = Math.sqrt(Math.max(0, 1 - cap * cap))
    const r = part.ra + (part.rb - part.ra) * t
    const radial: Vec3 = [
      (e1[0] * Math.cos(angle) + e2[0] * Math.sin(angle)) * ring + axis[0] * cap,
      (e1[1] * Math.cos(angle) + e2[1] * Math.sin(angle)) * ring + axis[1] * cap,
      (e1[2] * Math.cos(angle) + e2[2] * Math.sin(angle)) * ring + axis[2] * cap,
    ]
    const c = mix(part.a, part.b, t)
    const p: Vec3 = [c[0] + radial[0] * r * sx, c[1] + radial[1] * r, c[2] + radial[2] * r * sz]
    if (PARTS.some((other) => other !== part && insidePart(other, p))) continue
    const n = unit([radial[0] / sx, radial[1], radial[2] / sz])
    const shade = 0.8 + random() * 0.4
    const [fa, fb] = part.flex ?? [0, 0]
    out.push({
      p,
      n,
      u: flatten(Math.abs(dot(axis, n)) > 0.95 ? e1 : axis, n),
      // Thin parts get few splats per turn, so keep neighbours overlapping along the axis.
      s: [Math.max(Math.min(spacing * 0.8, r * 1.2), (total / count) * 1.6), Math.min(spacing * 0.55, r * 0.8), 0.004],
      rgb: [part.rgb[0] * shade, part.rgb[1] * shade, part.rgb[2] * shade],
      kind: part.kind ?? KIND.body,
      flex: fa + (fb - fa) * t,
      glint: random() < (part.glint ?? 0),
    })
  }
}

/** Open coat: a rippling shell from the shoulders to the calves, split at the front. */
function coatDabs(count: number, random: () => number, out: Dab[]) {
  const shell = (angle: number, v: number): Vec3 => {
    const flare = Math.max(0, v - 0.42) / 0.58
    const ripple = Math.sin(angle * 6 + v * 3) * 0.024 * flare
    const radius = 0.168 - 0.028 * Math.sin(Math.min(1, v / 0.42) * Math.PI) + 0.17 * flare ** 1.25 + ripple
    // angle 0 is the back. Tails swing to the performer's left, as if mid-turn.
    return [Math.sin(angle) * radius * 1.12 + 0.05 * flare * flare, 1.45 - v * 1.0, -Math.cos(angle) * radius * 0.92 - 0.06 * flare]
  }
  const spacing = Math.sqrt((1.0 * 1.35) / count)
  for (let i = 0; i < count; i += 1) {
    const v = (i + 0.5) / count
    const open = 2.35 - 0.35 * v
    const angle = (((i * 0.618034) % 1) * 2 - 1) * open
    const p = shell(angle, v)
    const du = unit(sub(shell(angle + 0.02, v), p))
    const dv = unit(sub(shell(angle, Math.min(v + 0.02, 1.02)), p))
    const n = unit(cross(du, dv))
    const lapel = Math.abs(angle) > open - 0.07
    const shade = 0.7 + random() * 0.7
    const rgb = lapel ? TROUSERS : COAT
    out.push({
      p, n, u: flatten(dv, n),
      s: [spacing * 0.9, spacing * 0.55, 0.004],
      rgb: [rgb[0] * shade, rgb[1] * shade, rgb[2] * shade],
      kind: KIND.cloth,
      flex: Math.max(0, v - 0.4) * 1.5,
      glint: random() < (lapel ? 0.3 : 0.035),
    })
  }
}

/** Hair as long thin splats that fall from the crown, swept to one side, with a few loose ends. */
function hairDabs(count: number, random: () => number, out: Dab[]) {
  for (let i = 0; i < count; i += 1) {
    const y = 1 - ((i + 0.5) / count) * 1.3
    const angle = i * 2.399963
    const ring = Math.sqrt(Math.max(0, 1 - y * y))
    const n: Vec3 = [Math.cos(angle) * ring, y, Math.sin(angle) * ring]
    // Keep the face clear below the fringe.
    if (n[2] > 0.35 && y < 0.22 + n[0] * 0.12) continue
    const loose = random() < 0.16
    const fall = flatten([
      n[0] * 0.55 + 0.42 + (random() - 0.5) * 0.5,
      -0.35 - (1 - Math.max(0, y)) * 0.8 + (random() - 0.5) * 0.4,
      n[2] * 0.6 + (random() - 0.5) * 0.4,
    ], n)
    const lift = loose ? 0.75 : 0.12
    const u = unit([fall[0] + n[0] * lift, fall[1] + n[1] * lift, fall[2] + n[2] * lift])
    const length = 0.018 + random() * 0.016
    // Fuller on top, tight at the sides.
    const shell = 1 + (0.1 + random() * 0.12) * Math.max(0, y) + random() * 0.05
    const shade = (0.45 + random() * 0.65) * (y < 0 ? 0.6 : 1)
    out.push({
      p: [
        n[0] * 0.092 * shell + u[0] * length * 0.5,
        1.725 + n[1] * 0.112 * shell + u[1] * length * 0.5,
        0.004 + n[2] * 0.106 * shell + u[2] * length * 0.5,
      ],
      n: flatten(n, u),
      u,
      s: [length, 0.0085, 0.006],
      rgb: [HAIR[0] * shade, HAIR[1] * shade, HAIR[2] * shade],
      kind: KIND.cloth,
      flex: 0.16,
      glint: false,
      strand: true,
    })
  }
}

function performerDabs(count: number, seed = 1207): Dab[] {
  const random = seededRandom(seed)
  const weights = PARTS.map((part) => partArea(part) * (part.weight ?? 1))
  const total = weights.reduce((sum, w) => sum + w, 0)
  const build = (limbs: number) => {
    const dabs: Dab[] = []
    PARTS.forEach((part, i) => limbDabs(part, Math.max(8, Math.round((limbs * weights[i]!) / total)), random, dabs))
    coatDabs(Math.round(count * 0.24), random, dabs)
    hairDabs(Math.round(count * 0.14), random, dabs)
    return dabs
  }
  // Samples buried inside a neighbouring part are dropped, so scale the request to land on `count`.
  const asked = count * 0.62
  const landed = build(asked).length
  const fixedShare = count * 0.37
  return build((asked * (count - fixedShare)) / Math.max(landed - fixedShare, 1)).slice(0, count)
}

/** Unit normal packed into the 24 integer bits a float holds exactly. */
function packNormal(n: Vec3) {
  const l = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2])
  let x = n[0] / l
  let y = n[1] / l
  if (n[2] < 0) {
    const ox = x
    x = (1 - Math.abs(y)) * (ox >= 0 ? 1 : -1)
    y = (1 - Math.abs(ox)) * (y >= 0 ? 1 : -1)
  }
  return Math.round((x * 0.5 + 0.5) * 4095) * 4096 + Math.round((y * 0.5 + 0.5) * 4095)
}

/** The live figure: normals travel with each splat so rim light follows the viewer. */
export function buildPerformer(count: number) {
  const buffer = new SplatBuffer(count)
  for (const dab of performerDabs(count)) {
    // Sequins are pinpricks, not patches.
    const s: Vec3 = dab.glint ? [0.006, 0.006, 0.004] : dab.s
    buffer.surface(
      dab.kind, dab.p, dab.u, cross(dab.n, dab.u), s, dab.rgb, 1.35,
      packNormal(dab.n), Math.min(dab.flex, 1.9) + (dab.glint ? 2 : 0),
    )
  }
  return buffer
}

const CELL = 0.0125
const COLUMNS = 144
const ROWS = 168

/** One flat splat of the camera feed, in metres on the performer's own scale. */
type FeedDab = { x: number; y: number; ux: number; uy: number; long: number; short: number; rgb: Vec3; bias: number }

/**
 * Camera feed for the screens: the figure projected to a mask, refilled with an
 * even lattice of dark splats, then edged with splats stretched along the
 * outline. Backlit on purpose, so it stays a silhouette when blown up.
 */
export function cameraFeed(count: number): FeedDab[] {
  const depth = new Float32Array(COLUMNS * ROWS).fill(-Infinity)
  const color = new Float32Array(COLUMNS * ROWS * 3)
  const light = unit([0.35, 0.7, 0.62])
  const figure = performerDabs(6000, 77)
  for (const dab of figure) {
    const c = Math.round(dab.p[0] / CELL) + COLUMNS / 2
    const r = Math.round(dab.p[1] / CELL) + 6
    const lit = 0.05 + 0.5 * Math.max(0, dot(dab.n, light))
    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
      const i = (r + dy) * COLUMNS + c + dx
      if (r + dy < 0 || r + dy >= ROWS || c + dx < 0 || c + dx >= COLUMNS || dab.p[2] <= depth[i]!) continue
      depth[i] = dab.p[2]
      for (let ch = 0; ch < 3; ch += 1) color[i * 3 + ch] = dab.rgb[ch]! * lit
    }
  }
  // Even out per-splat shading noise, which would show once enlarged.
  for (let pass = 0; pass < 2; pass += 1) {
    const before = color.slice()
    for (let r = 1; r < ROWS - 1; r += 1) for (let c = 1; c < COLUMNS - 1; c += 1) {
      const i = r * COLUMNS + c
      if (depth[i] === -Infinity) continue
      const near = [i, i - 1, i + 1, i - COLUMNS, i + COLUMNS].filter((j) => depth[j]! > -Infinity)
      for (let ch = 0; ch < 3; ch += 1) color[i * 3 + ch] = near.reduce((sum, j) => sum + before[j * 3 + ch]!, 0) / near.length
    }
  }
  // A blurred mask gives a smooth 0.5 contour and a usable gradient.
  let field = Float32Array.from(depth, (z) => (z > -Infinity ? 1 : 0))
  for (let pass = 0; pass < 2; pass += 1) {
    field = field.map((_, i) => {
      const c = i % COLUMNS
      const r = (i - c) / COLUMNS
      if (c < 1 || r < 1 || c >= COLUMNS - 1 || r >= ROWS - 1) return 0
      let sum = 0
      for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) sum += field[i + dy * COLUMNS + dx]!
      return sum / 9
    })
  }
  const inside = (c: number, r: number) => c >= 0 && r >= 0 && c < COLUMNS && r < ROWS && field[r * COLUMNS + c]! > 0.5
  let area = 0
  const edges: number[] = []
  for (let r = 1; r < ROWS - 1; r += 1) for (let c = 1; c < COLUMNS - 1; c += 1) {
    if (!inside(c, r)) continue
    area += 1
    if (!inside(c - 1, r) || !inside(c + 1, r) || !inside(c, r - 1) || !inside(c, r + 1)) edges.push(r * COLUMNS + c)
  }

  const dabs: FeedDab[] = []
  const outlineCount = Math.min(edges.length, Math.round(count * 0.35))
  const strands = figure.filter((dab) => dab.strand && dab.n[2] > -0.2)
  const strandCount = Math.min(strands.length, Math.round(count * 0.16))
  const step = Math.sqrt((area * CELL * CELL) / Math.max(1, count - outlineCount - strandCount))
  for (let y = 0; y < ROWS * CELL; y += step) for (let x = 0; x < COLUMNS * CELL; x += step) {
    const c = Math.round(x / CELL)
    const r = Math.round(y / CELL)
    if (!inside(c, r)) continue
    const i = (r * COLUMNS + c) * 3
    dabs.push({ x: x - (COLUMNS / 2) * CELL, y: y - 6 * CELL, ux: 1, uy: 0, long: step * 0.55, short: step * 0.55, rgb: [color[i]!, color[i + 1]!, color[i + 2]!], bias: 1.2 })
  }
  for (let k = 0; k < strandCount; k += 1) {
    const { p, n, u, s, rgb } = strands[Math.floor((k * strands.length) / strandCount)]!
    const planar = Math.hypot(u[0], u[1]) || 1
    const lit = 0.12 + 0.5 * Math.max(0, dot(n, light))
    dabs.push({ x: p[0], y: p[1], ux: u[0] / planar, uy: u[1] / planar, long: s[0] * 1.1, short: 0.007, rgb: [rgb[0] * lit, rgb[1] * lit, rgb[2] * lit], bias: 1.4 + p[2] })
  }
  for (let e = 0; e < outlineCount; e += 1) {
    const i = edges[Math.floor((e * edges.length) / outlineCount)]!
    const c = i % COLUMNS
    const r = (i - c) / COLUMNS
    const gx = field[i - 1]! - field[i + 1]!
    const gy = field[i - COLUMNS]! - field[i + COLUMNS]!
    const g = Math.hypot(gx, gy) || 1
    // Lit from above and behind: tops of the shoulders and arms burn, undersides fade.
    const rim = 0.08 + 1.5 * Math.max(0, (gy / g) * 0.7 + Math.abs(gx / g) * 0.4) ** 1.6
    dabs.push({
      x: (c - COLUMNS / 2) * CELL, y: (r - 6) * CELL, ux: -gy / g, uy: gx / g,
      long: CELL * 0.95 * Math.max(1, edges.length / outlineCount), short: 0.0042, rgb: [rim, rim, rim], bias: 1.5,
    })
  }
  return dabs
}

type Screen = {
  center: Vec3
  /** Screen axes as the audience sees them. */
  right: Vec3
  out: Vec3
  halfWidth: number
  halfHeight: number
  /** Scene units per metre of performer, and the figure height shown at the screen centre. */
  zoom: number
  focusY: number
  offsetX: number
  /** Texel B: 0 long face, 1 short face, -1 fixed screen. */
  group: number
  turn: number
}

/** Plays the camera feed on a screen, cropped at its edges. */
export function addFeed(buffer: SplatBuffer, feed: FeedDab[], screen: Screen) {
  const { center, right, out, zoom } = screen
  for (const dab of feed) {
    const x = screen.offsetX + dab.x * zoom
    const y = (dab.y - screen.focusY) * zoom
    if (Math.abs(x) + dab.long * zoom > screen.halfWidth || Math.abs(y) + dab.long * zoom > screen.halfHeight) continue
    const u: Vec3 = [right[0] * dab.ux, dab.uy, right[2] * dab.ux]
    buffer.surface(
      KIND.figure, [center[0] + right[0] * x + out[0] * 0.1, center[1] + y, center[2] + right[2] * x + out[2] * 0.1],
      u, cross(out, u), [dab.long * zoom, dab.short * zoom, 0.02], dab.rgb, 1.4, 0, screen.group, dab.bias, screen.turn,
    )
  }
}

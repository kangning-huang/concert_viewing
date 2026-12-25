import { FLOOR_PROP_MAX_HEIGHT } from '../SharedStage'
import { seededRandom } from '../stageTextures'
import { CANOPY, DECK, GRASS, IMAG, LED, LIFT, PERFORMER, TOWER } from './dimensions'
import { KIND } from './glsl'
import { logotype } from './logotype'
import { addFeed, cameraFeed } from './performer'
import { FIXED, LONG_FACE, SHORT_FACE, SplatBuffer, type Vec3 } from './SplatLayer'

const X: Vec3 = [1, 0, 0]
const Y: Vec3 = [0, 1, 0]
const Z: Vec3 = [0, 0, 1]
const BLACK: Vec3 = [0, 0, 0]
/** Solid surfaces push opacity past 1 so neighbouring splats close up. */
const SOLID = 1.5

type EdgePoint = { x: number; z: number; nx: number; nz: number; s: number }

function perimeterLength(width: number, depth: number, radius: number) {
  return 2 * (width + depth - 4 * radius) + 2 * Math.PI * radius
}

/** Point at arc length s around a rounded rectangle, starting at the middle of the front edge. */
function edgePoint(width: number, depth: number, radius: number, s: number): EdgePoint {
  const total = perimeterLength(width, depth, radius)
  const hx = width / 2 - radius
  const hz = depth / 2 - radius
  const arc = (Math.PI / 2) * radius
  let d = ((s % total) + total) % total
  const at = (x: number, z: number, nx: number, nz: number): EdgePoint => ({ x, z, nx, nz, s })
  const corner = (cx: number, cz: number, from: number, along: number) => {
    const a = from - along / radius
    return at(cx + Math.cos(a) * radius, cz + Math.sin(a) * radius, Math.cos(a), Math.sin(a))
  }
  if (d < hx) return at(d, depth / 2, 0, 1)
  d -= hx
  if (d < arc) return corner(hx, hz, Math.PI / 2, d)
  d -= arc
  if (d < 2 * hz) return at(width / 2, hz - d, 1, 0)
  d -= 2 * hz
  if (d < arc) return corner(hx, -hz, 0, d)
  d -= arc
  if (d < 2 * hx) return at(hx - d, -depth / 2, 0, -1)
  d -= 2 * hx
  if (d < arc) return corner(-hx, -hz, -Math.PI / 2, d)
  d -= arc
  if (d < 2 * hz) return at(-width / 2, -hz + d, -1, 0)
  d -= 2 * hz
  if (d < arc) return corner(-hx, hz, Math.PI, d)
  d -= arc
  return at(-hx + d, depth / 2, 0, 1)
}

function around(width: number, depth: number, radius: number, count: number, each: (p: EdgePoint, step: number, phase: number) => void) {
  const total = perimeterLength(width, depth, radius)
  const n = Math.max(12, Math.round(count))
  for (let i = 0; i < n; i += 1) each(edgePoint(width, depth, radius, ((i + 0.5) / n) * total), total / n, i / n)
}

/** Signed distance to a rounded rectangle centred on the origin. */
function edgeDistance(x: number, z: number, width: number, depth: number, radius: number) {
  const qx = Math.abs(x) - width / 2 + radius
  const qz = Math.abs(z) - depth / 2 + radius
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - radius
}

/** Lattice over a rectangle, about `count` points. Staggered rows hide the grid; LED walls keep it. */
function lattice(width: number, depth: number, count: number, each: (x: number, z: number, pitch: number) => void, stagger = 0.25) {
  const pitch = Math.sqrt((width * depth) / Math.max(count, 1))
  const cols = Math.max(1, Math.round(width / pitch))
  const rows = Math.max(1, Math.round(depth / pitch))
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      each(((c + 0.5 + (r % 2 ? stagger : -stagger)) / cols - 0.5) * width, ((r + 0.5) / rows - 0.5) * depth, pitch)
    }
  }
}

export type StageBudget = {
  /** Splats on screen in total, including the performer and light passes. */
  total: number
  performer: number
  beams: number
  haze: number
  imagScreens: 2 | 4
}

/** Straight bar as a chain of long splats. */
function bar(buffer: SplatBuffer, from: Vec3, to: Vec3, radius: number, segments: number, rgb: Vec3, wash: number, kind: number = KIND.matte, bias = 0) {
  const d: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
  const length = Math.hypot(...d)
  const u: Vec3 = [d[0] / length, d[1] / length, d[2] / length]
  const v: Vec3 = Math.abs(u[1]) > 0.9 ? [1, 0, 0] : [-u[2] / Math.hypot(u[0], u[2]), 0, u[0] / Math.hypot(u[0], u[2])]
  // Gram-Schmidt for the near-vertical case.
  const k = u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
  const w: Vec3 = [v[0] - u[0] * k, v[1] - u[1] * k, v[2] - u[2] * k]
  const l = Math.hypot(...w)
  const side: Vec3 = [w[0] / l, w[1] / l, w[2] / l]
  for (let i = 0; i < segments; i += 1) {
    const t = (i + 0.5) / segments
    buffer.surface(kind, [from[0] + d[0] * t, from[1] + d[1] * t, from[2] + d[2] * t], u, side, [(length / segments) * 0.55, radius, radius], rgb, SOLID, wash, 0, bias)
  }
}

/** The opaque stage: everything that is sorted and alpha-blended, except the performer. */
export function buildStage(budget: StageBudget, solidCount: number): SplatBuffer {
  const buffer = new SplatBuffer(solidCount)
  const random = seededRandom(2026)
  const k = budget.total / 120000
  const q = (atUltra: number, floor = 0) => Math.max(floor, Math.round(atUltra * k))
  const steel: Vec3 = [0.03, 0.032, 0.042]

  // ── LED monolith ─────────────────────────────────────────────────────────
  // Only the two faces turned to the camera exist; the shader swings them round.
  const ledY = LED.bottom + LED.height / 2
  const faces = [
    { width: LED.width, u: X, at: (x: number, y: number): Vec3 => [x, y, LED.depth / 2], turn: LONG_FACE, group: 0 },
    { width: LED.depth, u: [0, 0, -1] as Vec3, at: (x: number, y: number): Vec3 => [LED.width / 2, y, -x], turn: SHORT_FACE, group: 1 },
  ]
  const ledCount = q(k > 0.2 ? 42000 : 37000)
  for (const face of faces) {
    const share = face.width / (LED.width + LED.depth)
    lattice(face.width, LED.height, ledCount * share, (x, y, pitch) => {
      const s = pitch * 0.5
      buffer.surface(KIND.led, face.at(x, ledY + y), face.u, Y, [s, s, 0.02], [face.width / 2, face.group, 0], SOLID, x, y, 0, face.turn)
    }, 0)
    for (const dab of logotype(10.2, q(1700, 360))) {
      const out: Vec3 = face.group === 0 ? Z : X
      const p = face.at(dab.x, ledY + dab.y)
      const u: Vec3 = [face.u[0] * dab.dx, dab.dy, face.u[2] * dab.dx]
      const v: Vec3 = [face.u[0] * -dab.dy, dab.dx, face.u[2] * -dab.dy]
      buffer.surface(
        KIND.logo, [p[0] + out[0] * 0.08, p[1], p[2] + out[2] * 0.08], u, v,
        [dab.sigmaAlong, dab.sigmaAcross, 0.02], BLACK, SOLID, dab.order, face.group, 1.2, face.turn,
      )
    }
  }
  const feed = cameraFeed(q(2400, 340))
  addFeed(buffer, feed, {
    center: [0, ledY, LED.depth / 2], right: X, out: Z, halfWidth: LED.width / 2, halfHeight: LED.height / 2 - 0.1,
    zoom: 13, focusY: 1.42, offsetX: 5, group: 0, turn: LONG_FACE,
  })
  addFeed(buffer, feed, {
    center: [LED.width / 2, ledY, 0], right: [0, 0, -1], out: X, halfWidth: LED.depth / 2, halfHeight: LED.height / 2 - 0.1,
    zoom: 13, focusY: 1.42, offsetX: 1.5, group: 1, turn: SHORT_FACE,
  })
  // Glowing box edges.
  const hx = LED.width / 2 + 0.05
  const hz = LED.depth / 2 + 0.05
  const edgeStep = 0.5 / Math.sqrt(k)
  for (const y of [LED.bottom, LED.bottom + LED.height]) {
    for (const s of [-1, 1]) {
      bar(buffer, [-hx, y, s * hz], [hx, y, s * hz], 0.07, Math.ceil(LED.width / edgeStep), BLACK, 0, KIND.frame, 0.4)
      bar(buffer, [s * hx, y, -hz], [s * hx, y, hz], 0.07, Math.ceil(LED.depth / edgeStep), BLACK, 0, KIND.frame, 0.4)
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bar(buffer, [sx * hx, LED.bottom, sz * hz], [sx * hx, LED.bottom + LED.height, sz * hz], 0.07, Math.ceil(LED.height / edgeStep), BLACK, 0, KIND.frame, 0.4)
  // Underside and roof of the box.
  lattice(LED.width, LED.depth, q(2200), (x, z, pitch) => {
    const rib = Math.abs(((x / 3) % 1 + 1) % 1 - 0.5) > 0.4 ? 0.1 : 0.035
    buffer.surface(KIND.matte, [x, LED.bottom, z], X, Z, [pitch * 0.55, pitch * 0.55, 0.04], [0.014, 0.014, 0.02], SOLID, rib)
  })
  lattice(LED.width, LED.depth, q(1000), (x, z, pitch) => {
    buffer.surface(KIND.matte, [x, LED.bottom + LED.height, z], X, Z, [pitch * 0.55, pitch * 0.55, 0.04], [0.01, 0.01, 0.014], SOLID, 0.02)
  })

  // ── Deck: glossy inner floor, runway ring, fascia, lamp line ─────────────
  const innerWidth = DECK.width - DECK.ringWidth * 2
  const innerDepth = DECK.depth - DECK.ringWidth * 2
  const innerRadius = Math.max(DECK.radius - DECK.ringWidth, 1)
  lattice(innerWidth, innerDepth, q(6600), (x, z, pitch) => {
    if (edgeDistance(x, z, innerWidth, innerDepth, innerRadius) > 0) return
    buffer.surface(KIND.floor, [x, DECK.floor, z], X, Z, [pitch * 0.55, pitch * 0.55, 0.02], [0.012, 0.013, 0.019], SOLID, random() * 0.5)
  })
  lattice(DECK.width, DECK.depth, q(15500), (x, z, pitch) => {
    const d = edgeDistance(x, z, DECK.width, DECK.depth, DECK.radius)
    if (d > -pitch * 0.3 || edgeDistance(x, z, innerWidth, innerDepth, innerRadius) < 0) return
    const seam = Math.abs((((x + z) / 2.4) % 1 + 1) % 1 - 0.5) > 0.46
    const base = seam ? 0.008 : 0.02 + random() * 0.012
    buffer.surface(
      KIND.floor, [x, DECK.height, z], X, Z, [pitch * 0.56, pitch * 0.56, 0.02],
      [base, base, base * 1.3], SOLID, random(), 0,
    )
  })
  // Two inlaid light lines run the length of the runway (nest_攻略_0008).
  for (const inset of [1.5, 3.6]) {
    around(DECK.width - inset * 2, DECK.depth - inset * 2, DECK.radius - inset, q(420, 84), (p, step) => {
      buffer.surface(KIND.frame, [p.x, DECK.height + 0.02, p.z], [p.nz, 0, -p.nx], Y, [step * 0.6, 0.01, 0.035], BLACK, 0.55, 0, 0, 0.5)
    })
  }
  const wall = (width: number, depth: number, radius: number, bottom: number, height: number, count: number, kind: number, shade: number, inward = false) => {
    const pitch = Math.sqrt((perimeterLength(width, depth, radius) * height) / count)
    const rows = Math.max(2, Math.round(height / pitch))
    for (let r = 0; r < rows; r += 1) {
      const y = bottom + ((r + 0.5) / rows) * height
      around(width, depth, radius, perimeterLength(width, depth, radius) / pitch, (p, step) => {
        const tangent: Vec3 = [p.nz, 0, -p.nx]
        const slat = Math.sin(p.s * 4.4) > 0.55 ? 0.35 : 1
        const c = shade * slat * (inward ? 0.6 : 1)
        buffer.surface(kind, [p.x, y, p.z], tangent, Y, [step * 0.56, (height / rows) * 0.56, 0.03], [c, c, c * 1.25], SOLID, kind === KIND.fascia ? bottom + height - y : 0.05, p.s)
      })
    }
  }
  wall(DECK.width, DECK.depth, DECK.radius, 0, DECK.height, q(4200), KIND.fascia, 0.02)
  wall(innerWidth, innerDepth, innerRadius, DECK.floor, DECK.height - DECK.floor, q(700), KIND.fascia, 0.02, true)
  around(DECK.width + 0.1, DECK.depth + 0.1, DECK.radius, q(900, 170), (p, step) => {
    buffer.surface(KIND.frame, [p.x, DECK.height + 0.05, p.z], [p.nz, 0, -p.nx], Y, [step * 0.6, 0.05, 0.05], BLACK, SOLID, 0, 0, 0.3)
  })
  around(DECK.width - 0.5, DECK.depth - 0.5, DECK.radius, q(150, 72), (p, _step, phase) => {
    buffer.surface(KIND.bulb, [p.x, DECK.height + 0.24, p.z], X, Y, [0.1, 0.1, 0.1], BLACK, SOLID, phase, 1, 0.4)
  })

  // Lift platform (nest_攻略_0008): pale top with a dark inlay, lit rim.
  const top = DECK.height + LIFT.height
  lattice(LIFT.half * 2, LIFT.half * 2, q(620, 160), (x, z, pitch) => {
    const inlay = Math.abs(Math.max(Math.abs(x), Math.abs(z)) - 1.18) < 0.09
    const c = inlay ? 0.01 : 0.14
    buffer.surface(KIND.floor, [x, top, LIFT.z + z], X, Z, [pitch * 0.55, pitch * 0.55, 0.015], [c, c, c * 1.05], SOLID, 0.4, 0, 0.1)
  })
  for (const [u, nx, nz] of [[X, 0, 1], [X, 0, -1], [Z, 1, 0], [Z, -1, 0]] as [Vec3, number, number][]) {
    lattice(LIFT.half * 2, LIFT.height, q(150, 40), (a, y, pitch) => {
      buffer.surface(KIND.matte, [nx * LIFT.half + u[0] * a, DECK.height + LIFT.height / 2 + y, LIFT.z + nz * LIFT.half + u[2] * a], u, Y, [pitch * 0.55, pitch * 0.55, 0.02], [0.02, 0.02, 0.026], SOLID, 0.08)
    })
    bar(buffer, [nx * LIFT.half - u[0] * LIFT.half, top, LIFT.z + nz * LIFT.half - u[2] * LIFT.half], [nx * LIFT.half + u[0] * LIFT.half, top, LIFT.z + nz * LIFT.half + u[2] * LIFT.half], 0.022, 24, BLACK, 0, KIND.frame, 0.2)
  }

  // ── Canopy: roof sheet, fascia, truss, light lines, lamps ───────────────
  const roofY = CANOPY.bottom + CANOPY.height - 0.4
  lattice(CANOPY.width, CANOPY.depth, q(3600), (x, z, pitch) => {
    const d = edgeDistance(x, z, CANOPY.width, CANOPY.depth, CANOPY.radius)
    if (d > -0.2) return
    // The roof edge curls upward (nest_226_0001).
    buffer.surface(KIND.matte, [x, roofY - Math.min(1.4, -d * 0.35), z], X, Z, [pitch * 0.56, pitch * 0.56, 0.05], [0.016, 0.017, 0.024], SOLID, 0.025)
  })
  wall(CANOPY.width, CANOPY.depth, CANOPY.radius, CANOPY.bottom, CANOPY.height, q(3000), KIND.matte, 0.035)
  for (const y of [CANOPY.bottom + 0.1, CANOPY.bottom + CANOPY.height]) {
    around(CANOPY.width + 0.2, CANOPY.depth + 0.2, CANOPY.radius, q(700, 120), (p, step) => {
      buffer.surface(KIND.frame, [p.x, y, p.z], [p.nz, 0, -p.nx], Y, [step * 0.6, 0.06, 0.06], BLACK, SOLID, 0, 0, 0.4)
    })
  }
  around(CANOPY.width + 0.5, CANOPY.depth + 0.5, CANOPY.radius, q(132, 64), (p, _step, phase) => {
    buffer.surface(KIND.bulb, [p.x, CANOPY.bottom + 1.6, p.z], X, Y, [0.125, 0.125, 0.125], BLACK, SOLID, phase, 0, 0.6)
  })
  // Trusses: two chords each, webbed with diagonals. Long splats make this cheap.
  const spacing = k > 0.5 ? 4 : 8
  const trussY = CANOPY.bottom - 0.2
  const chord = k > 0.3 ? 14 : 7
  for (let x = -20; x <= 20; x += spacing) {
    const reach = Math.abs(x) > 16 ? 10 : 13.5
    for (const y of [trussY, trussY - 1]) bar(buffer, [x, y, -reach], [x, y, reach], 0.07, chord, steel, 0.22)
    if (k > 0.3) for (let z = -reach; z < reach - 0.5; z += 1.5) bar(buffer, [x, trussY - ((z / 1.5) & 1), z], [x, trussY - (1 - ((z / 1.5) & 1)), z + 1.5], 0.035, 1, steel, 0.2)
  }
  for (const z of [-12, -6, 0, 6, 12]) {
    for (const y of [trussY, trussY - 1]) bar(buffer, [-19, y, z], [19, y, z], 0.07, chord + 4, steel, 0.22)
  }
  for (const z of [-11.4, 0, 11.4]) {
    for (let x = -18; x <= 18; x += k > 0.3 ? 2 : 4) {
      buffer.surface(KIND.matte, [x, trussY - 1.5, z], X, Y, [0.17, 0.26, 0.17], steel, SOLID, 0.16)
      buffer.surface(KIND.bulb, [x, trussY - 1.82, z], X, Z, [0.11, 0.11, 0.05], BLACK, SOLID, 0, 2, 0.2)
    }
  }
  // Moving heads hanging from the rim, where the fan beams start.
  around(CANOPY.width - 1.6, CANOPY.depth - 1.6, CANOPY.radius - 0.8, budget.beams * 0.4, (p) => {
    buffer.surface(KIND.matte, [p.x, CANOPY.bottom - 0.5, p.z], X, Y, [0.22, 0.32, 0.22], steel, SOLID, 0.2)
  })

  // ── Lattice legs, visible under the box and between box and canopy ───────
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    for (const [bottom, height] of [[DECK.floor, LED.bottom - DECK.floor], [LED.bottom + LED.height, CANOPY.bottom - LED.bottom - LED.height]] as const) {
      const cx = sx * TOWER.x
      const cz = sz * TOWER.z
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const
      const segments = Math.max(3, Math.round(height / (k > 0.3 ? 0.8 : 1.6)))
      for (const [ax, az] of corners) bar(buffer, [cx + ax * TOWER.half, bottom, cz + az * TOWER.half], [cx + ax * TOWER.half, bottom + height, cz + az * TOWER.half], 0.09, segments, steel, 0.3)
      const step = k > 0.3 ? 1.1 : 2.1
      for (let y = 0; y + step <= height + 0.01; y += step) {
        corners.forEach(([ax, az], i) => {
          const [bx, bz] = corners[(i + 1) % 4]!
          const flip = Math.round(y / step) % 2
          bar(buffer, [cx + ax * TOWER.half, bottom + y + flip * step, cz + az * TOWER.half], [cx + bx * TOWER.half, bottom + y + (1 - flip) * step, cz + bz * TOWER.half], 0.045, k > 0.3 ? 3 : 1, steel, 0.34)
        })
      }
    }
  }

  // Curved line arrays hung outside the LED faces (nest_526_0004).
  for (const x of [-13, 13]) for (const side of [-1, 1]) {
    for (let i = 0; i < 11; i += 1) {
      const curl = (i / 10) ** 2 * 0.5
      for (const ox of k > 0.3 ? [-0.6, -0.36, -0.12, 0.12, 0.36, 0.6] : [-0.35, 0.35]) {
        buffer.surface(KIND.matte, [x + ox, CANOPY.bottom - 3 - i * 0.62, side * (LED.depth / 2 + 1.1 + curl * 0.7)], X, [0, Math.cos(curl), Math.sin(curl) * side], [k > 0.3 ? 0.125 : 0.36, 0.26, 0.3], [0.012, 0.012, 0.016], SOLID, 0.06)
      }
    }
  }

  // Low cases on the grass. SIGHTLINE RULE: never above FLOOR_PROP_MAX_HEIGHT, and none on the centre line.
  for (let x = -26; x <= 26; x += 6.5) {
    if (x === 0) continue
    for (const side of [-1, 1]) for (const ox of [-0.5, 0, 0.5]) {
      const half = (FLOOR_PROP_MAX_HEIGHT - GRASS.bed) / 2
      buffer.surface(KIND.matte, [x + ox, GRASS.bed + half * 0.6, side * (GRASS.depth / 2 - 2.2)], X, Y, [0.3, half * 0.32, 0.26], [0.014, 0.014, 0.02], SOLID, 0.05)
    }
  }

  // ── Side screens, beyond the short ends and clear of floor sightlines ────
  const slots = ([[-1, 1], [1, 1], [1, -1], [-1, -1]] as const).filter((_, i) => budget.imagScreens === 4 || i % 2 === 0)
  for (const [sx, sz] of slots) {
    const angle = Math.atan2(-sx * IMAG.x * 0.5, sz * IMAG.z)
    const right: Vec3 = [Math.cos(angle), 0, -Math.sin(angle)]
    const out: Vec3 = [Math.sin(angle), 0, Math.cos(angle)]
    const center: Vec3 = [sx * IMAG.x, IMAG.bottom + IMAG.height / 2, sz * IMAG.z]
    const at = (x: number, y: number, d: number): Vec3 => [center[0] + right[0] * x + out[0] * d, center[1] + y, center[2] + right[2] * x + out[2] * d]
    lattice(IMAG.width, IMAG.height, q(1250, 240), (x, y, pitch) => {
      buffer.surface(KIND.imag, at(x, y, 0), right, Y, [pitch * 0.55, pitch * 0.55, 0.02], BLACK, SOLID, x, y)
    })
    addFeed(buffer, feed, { center, right, out, halfWidth: IMAG.width / 2, halfHeight: IMAG.height / 2, zoom: 15, focusY: 1.24, offsetX: 1.4, group: -1, turn: FIXED })
    for (const s of [-1, 1]) bar(buffer, at(s * (IMAG.width / 2 + 0.12), -IMAG.height / 2, 0.05), at(s * (IMAG.width / 2 + 0.12), IMAG.height / 2, 0.05), 0.08, 20, BLACK, 0, KIND.frame, 0.3)
    lattice(IMAG.width, IMAG.height, q(160, 60), (x, y, pitch) => {
      buffer.surface(KIND.matte, at(x, y, -0.5), right, Y, [pitch * 0.6, pitch * 0.6, 0.03], [0.012, 0.012, 0.016], SOLID, 0.02)
    })
  }

  // ── Grass takes whatever is left, so every tier lands exactly on its budget ──
  const remaining = solidCount - buffer.count
  const beds = Math.round(remaining * 0.2)
  const inGrass = () => {
    for (;;) {
      const x = (random() - 0.5) * GRASS.width
      const z = (random() - 0.5) * GRASS.depth
      if (edgeDistance(x, z, GRASS.width, GRASS.depth, GRASS.radius) < -0.2 && edgeDistance(x, z, DECK.width, DECK.depth, DECK.radius) > 0.15) return [x, z] as const
    }
  }
  const bedSize = Math.sqrt(1300 / Math.max(beds, 1))
  // Fewer blades get wider, so the field reads as grass on every tier.
  const bladeSize = Math.min(4, Math.sqrt(16000 / Math.max(remaining, 1)))
  // SIGHTLINE RULE again: blade tips (two sigma up) stop at the prop limit.
  const tallest = (FLOOR_PROP_MAX_HEIGHT - GRASS.bed) / 2.8
  for (let i = 0; i < remaining; i += 1) {
    const [x, z] = inGrass()
    if (i < beds) {
      const g = 0.6 + random() * 0.6
      buffer.surface(KIND.grass, [x, GRASS.bed, z], X, Z, [bedSize * 0.62, bedSize * 0.62, 0.05], [0.012 * g, 0.045 * g, 0.013 * g], SOLID, 0.3, random())
    } else {
      const height = tallest * (0.6 + random() * 0.4)
      const lean = random() * 6.283
      const u: Vec3 = [Math.sin(lean) * 0.32, 0.9474, Math.cos(lean) * 0.32]
      const v: Vec3 = [Math.cos(lean), 0, -Math.sin(lean)]
      const g = 0.6 + random() * 0.8
      buffer.surface(KIND.grass, [x, GRASS.bed + height * 0.8, z], u, v, [height, 0.05 * bladeSize, 0.05 * bladeSize], [0.03 * g, 0.12 * g, 0.03 * g], 1.1, 0.6 + random() * 0.6, random())
    }
  }
  return buffer
}

/** Light-only pass: beams, haze, halos, embers, confetti. Order-independent, never sorted. */
export function buildLight(budget: StageBudget): SplatBuffer {
  const buffer = new SplatBuffer(4096)
  const random = seededRandom(808)
  const k = budget.total / 120000
  const q = (atUltra: number, floor = 0) => Math.max(floor, Math.round(atUltra * k))
  const white: Vec3 = [1, 1, 1]

  const beam = (origin: Vec3, dir: Vec3, group: number, length: number, end: number, strength: number, phase: number, sway: number, tint: number) => {
    const n = budget.beams > 40 ? 9 : 6
    const l = Math.hypot(...dir)
    for (let i = 0; i < n; i += 1) {
      const f = (i + 0.5) / n
      // Spacing under two sigma, so the chain sums to a smooth shaft.
      buffer.light(
        KIND.beam, origin, [dir[0] / l, dir[1] / l, dir[2] / l], f * length, (length / n) * 0.62, 0.07 + end * f,
        [group, f, tint], strength * (1 - f) ** 1.5 * (1 - 0.35 * f), phase, sway,
      )
    }
  }
  const down = Math.round(budget.beams * 0.4)
  const up = Math.round(budget.beams * 0.28)
  const floor = budget.beams - down - up
  around(CANOPY.width - 1.6, CANOPY.depth - 1.6, CANOPY.radius - 0.8, down, (p, _s, phase) => {
    const fan = (Math.round(phase * down) % 3) - 1
    beam([p.x, CANOPY.bottom - 0.8, p.z], [p.nx * 0.75 - p.nz * fan * 0.3, -0.85, p.nz * 0.75 + p.nx * fan * 0.3], 0, 38, 0.8, 0.13, phase * 26, 0.24, 0.6)
  })
  around(CANOPY.width - 1, CANOPY.depth - 1, CANOPY.radius - 0.5, up, (p, _s, phase) => {
    beam([p.x, CANOPY.bottom + CANOPY.height + 0.3, p.z], [p.nx * 0.7 + p.x * 0.02, 1, p.nz * 0.7], 1, 46, 1.25, 0.15, phase * 31, 0.4, 0.5)
  })
  around(DECK.width - 1.4, DECK.depth - 1.4, DECK.radius - 0.7, floor, (p, _s, phase) => {
    // Keep the shafts off the performer's front.
    if (p.z > 10 && Math.abs(p.x) < 6) return
    beam([p.x, DECK.height + 0.15, p.z], [p.nx * 0.28 + Math.sin(phase * 40) * 0.25, 1, p.nz * 0.28], 2, 17, 0.36, 0.17, phase * 44, 0.5, 0.7)
  })

  // Haze: flattened puffs, thickest at deck level, under the box and above the canopy.
  for (let i = 0; i < budget.haze; i += 1) {
    const angle = random() * Math.PI * 2
    const band = i % 4
    const reach = band === 1 ? 0.55 : band === 3 ? 1.1 : 1
    const y = band === 0 ? 3 + random() * 2 : band === 1 ? 4.5 + random() * 4 : band === 2 ? 11 + random() * 13 : 30 + random() * 9
    const wide = band === 0 ? 5 : 5.5 + random() * 3
    buffer.light(
      KIND.haze, [Math.cos(angle) * (17 + random() * 14) * reach, y, Math.sin(angle) * (11 + random() * 12) * reach], Y, 0,
      wide * (band === 0 ? 0.24 : 0.55), wide, [random(), 0, 0], (band === 0 ? 0.034 : 0.02) * Math.sqrt(60 / budget.haze), random() * 20,
    )
  }

  // Bloom the LED box throws into the haze around it, and fire licking along its edges.
  const ledY = LED.bottom + LED.height / 2
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i += 1) buffer.light(KIND.faceGlow, [(i - 2) * 7.4, ledY - 0.5, s * (LED.depth / 2 + 2.6)], X, 0, 4.6, 4.2, [random(), 0, 0], 0.014)
    for (let i = 0; i < 3; i += 1) buffer.light(KIND.faceGlow, [s * (LED.width / 2 + 2.6), ledY - 0.5, (i - 1) * 6.6], Z, 0, 4.4, 4.2, [random(), 0, 0], 0.014)
    // Spill down onto the runway.
    for (let i = 0; i < 4; i += 1) buffer.light(KIND.faceGlow, [(i - 1.5) * 11, 4.4, s * 13], X, 0, 6, 1.7, [1, 0, 0], 0.018)
  }
  const edge = (from: Vec3, to: Vec3, rise: number, count: number) => {
    const d: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
    const l = Math.hypot(...d)
    for (let i = 0; i < count; i += 1) {
      const t = (i + 0.5) / count
      buffer.light(KIND.flame, [from[0] + d[0] * t, from[1] + d[1] * t, from[2] + d[2] * t], [d[0] / l, d[1] / l, d[2] / l], 0, (l / count) * 0.7, 0.2, white, 0.34, random(), rise)
    }
  }
  const ex = LED.width / 2 + 0.15
  const ez = LED.depth / 2 + 0.15
  for (const s of [-1, 1]) {
    for (const [y, rise] of [[LED.bottom, 0.15], [LED.bottom + LED.height, 1]] as const) {
      edge([-ex, y, s * ez], [ex, y, s * ez], rise, q(48, 16))
      edge([s * ex, y, -ez], [s * ex, y, ez], rise, q(28, 10))
    }
    for (const z of [-1, 1]) edge([s * ex, LED.bottom, z * ez], [s * ex, LED.bottom + LED.height, z * ez], 0, q(18, 8))
  }

  // Lamp halos share their phase with the solid bulbs, so both chase together.
  around(CANOPY.width + 0.5, CANOPY.depth + 0.5, CANOPY.radius, q(132, 64), (p, _s, phase) => {
    buffer.light(KIND.halo, [p.x + p.nx * 0.1, CANOPY.bottom + 1.6, p.z + p.nz * 0.1], Y, 0, 0.36, 0.36, white, 0.075, phase, 0)
  })
  around(DECK.width - 0.5, DECK.depth - 0.5, DECK.radius, q(150, 72), (p, _s, phase) => {
    buffer.light(KIND.halo, [p.x, DECK.height + 0.24, p.z], Y, 0, 0.26, 0.26, white, 0.09, phase, 1)
  })

  // Light raked over the field, long flat splats fanning out from the deck.
  around(GRASS.width, GRASS.depth, GRASS.radius, q(64, 28), (p, _s, phase) => {
    for (let i = 0; i < 3; i += 1) {
      const reach = 6 + i * 12
      buffer.light(KIND.field, [p.x + p.nx * reach, 0.2, p.z + p.nz * reach], [p.nx, 0, p.nz], 0, 7.5, 0.55 + i * 0.3, white, 0.11 / (1 + i * 0.7), phase * 50)
    }
  })

  // Performer: follow spots, backlight and a level lens streak.
  const chest: Vec3 = [PERFORMER.x, PERFORMER.y + 1.1, PERFORMER.z]
  for (const [ox, oy, oz, strength] of [[0, 26.4, 14.2, 0.05], [-20, 26.4, 11, 0.035], [20, 26.4, 11, 0.035]] as const) {
    const d: Vec3 = [chest[0] - ox, PERFORMER.y - oy, chest[2] - oz]
    const l = Math.hypot(...d)
    const n = 10
    for (let i = 0; i < n; i += 1) {
      const t = (i + 0.5) / n
      buffer.light(KIND.glow, [ox + d[0] * t, oy + d[1] * t, oz + d[2] * t], [d[0] / l, d[1] / l, d[2] / l], 0, (l / n) * 0.6, 0.1 + 0.62 * t, [1, 0.96, 0.9], strength * (0.4 + 0.6 * t), 0, 0.35)
    }
  }
  buffer.light(KIND.aura, [0, 1.25, 0], Y, 0.7, 0.95, 0.62, [0.25, 0, 0], 0.4)
  buffer.light(KIND.aura, [0, 1.5, 0], Y, 1.2, 2.3, 1.9, [0.85, 0, 0], 0.11)
  buffer.light(KIND.aura, [0, 1.35, 0], X, 0.9, 3.4, 0.05, [0.2, 0, 0], 0.28, 0, 1)
  buffer.light(KIND.aura, [0, 0.12, 0], Y, 0.1, 0.1, 1.5, [0.4, 0, 0], 0.12)

  // Embers rise and confetti falls around the box. They are light, not props, so they block nothing.
  for (let i = 0, n = q(900, 100); i < n; i += 1) {
    const p = edgePoint(DECK.width, DECK.depth, DECK.radius, random() * 160)
    const inset = 0.45 + random() * 0.65
    const size = 0.022 + random() * 0.035
    buffer.light(KIND.ember, [p.x * inset, 1.5, p.z * inset], Y, 0, size * 2.4, size, [random(), 0, 0], 0.9, random(), 0.03 + random() * 0.05)
  }
  const paper: Vec3[] = [[1.6, 0.25, 0.9], [0.4, 1.3, 1.6], [1.6, 1.2, 0.3], [0.8, 0.4, 1.7], [1.4, 1.4, 1.5]]
  for (let i = 0, n = q(900, 100); i < n; i += 1) {
    buffer.light(KIND.confetti, [(random() - 0.5) * 78, 0.5, (random() - 0.5) * 62], Y, 0, 0.12, 0.045, paper[i % paper.length]!, 0.85, random(), 0.025 + random() * 0.03)
  }
  return buffer
}

import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { QualitySettings } from './quality'
import {
  beamTexture,
  contactShadowTexture,
  deckGlowTexture,
  deckPlateTexture,
  fasciaTexture,
  glowSpriteTexture,
  grassBedTexture,
  hazeSpriteTexture,
  seededRandom,
} from './stageTextures'

/**
 * Shared tour stage kit: identical every city (Nest photos transfer).
 *
 * NON-METRIC: no cited stage measurements exist, so every dimension is in
 * arbitrary scene units. Only the proportions and layout come from the photos
 * in assets/refs/xhs/nest/ (e.g. nest_526_0001, nest_526_0004, nest_226_0001,
 * nest_801_0006, nest_皇帝位_0001). Do not derive seat distances from this
 * geometry.
 *
 * Models the raised show pose only; the photos also show the LED volume
 * lowered to the deck.
 *
 * SIGHTLINE RULE: anything standing on the field stays under
 * FLOOR_PROP_MAX_HEIGHT, which is below floor eye height, so it cannot block a
 * floor seat's view. Tall items (IMAG screens) stay out beyond the short ends,
 * behind the floor blocks' lines to the stage. Animal mascots or sculptures, if
 * added later, go behind or below seats and never between a floor seat and the
 * stage. The kit has none today.
 */

const LED = { width: 36, height: 13, depth: 20, bottom: 10 }
const DECK = { width: 48, depth: 34, radius: 7, ringWidth: 5, height: 2.4 }
const CANOPY = { width: 44, depth: 30, radius: 8, bottom: 27, height: 3 }
const GRASS = { width: 62, depth: 48, radius: 11, bedHeight: 0.5, bladeHeight: 0.85 }
const TOWER_WIDTH = 1.6
const IMAG = { width: 12, height: 20, bottom: 1.5, x: 62, z: 26 }
export const FLOOR_PROP_MAX_HEIGHT = 1.2

function roundedRect(width: number, depth: number, radius: number) {
  const x = width / 2
  const y = depth / 2
  const shape = new THREE.Shape()
  shape.moveTo(-x + radius, -y)
  shape.lineTo(x - radius, -y)
  shape.absarc(x - radius, -y + radius, radius, -Math.PI / 2, 0, false)
  shape.lineTo(x, y - radius)
  shape.absarc(x - radius, y - radius, radius, 0, Math.PI / 2, false)
  shape.lineTo(-x + radius, y)
  shape.absarc(-x + radius, y - radius, radius, Math.PI / 2, Math.PI, false)
  shape.lineTo(-x, -y + radius)
  shape.absarc(-x + radius, -y + radius, radius, Math.PI, Math.PI * 1.5, false)
  return shape
}

function extrude(shape: THREE.Shape, height: number) {
  // three r175 builds no cap triangles when bevelEnabled is false, so use a zero-size bevel.
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: true, bevelSize: 0, bevelThickness: 0, bevelSegments: 1, curveSegments: 10 })
  geometry.rotateX(-Math.PI / 2)
  return geometry
}

function ring(outer: THREE.Shape, inner: THREE.Shape, height: number) {
  const shape = new THREE.Shape(outer.getPoints(10))
  shape.holes.push(new THREE.Path(inner.getPoints(10)))
  return extrude(shape, height)
}

/** Signed distance to a rounded rectangle centred on the origin. */
function roundedRectDistance(x: number, z: number, width: number, depth: number, radius: number) {
  const qx = Math.abs(x) - width / 2 + radius
  const qz = Math.abs(z) - depth / 2 + radius
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - radius
}

const deckOuter = roundedRect(DECK.width, DECK.depth, DECK.radius)
const deckInner = roundedRect(
  DECK.width - DECK.ringWidth * 2,
  DECK.depth - DECK.ringWidth * 2,
  Math.max(DECK.radius - DECK.ringWidth, 1),
)
const canopyOuter = roundedRect(CANOPY.width, CANOPY.depth, CANOPY.radius)
const grassOuter = roundedRect(GRASS.width, GRASS.depth, GRASS.radius)

const deckRingGeometry = ring(deckOuter, deckInner, DECK.height)
const deckFloorGeometry = extrude(deckInner, DECK.height)
const deckRimGeometry = ring(roundedRect(DECK.width + 0.2, DECK.depth + 0.2, DECK.radius + 0.1), roundedRect(DECK.width - 0.24, DECK.depth - 0.24, DECK.radius - 0.12), 0.18)
const canopyGeometry = extrude(canopyOuter, CANOPY.height)
const canopyRimGeometry = ring(roundedRect(CANOPY.width + 0.2, CANOPY.depth + 0.2, CANOPY.radius + 0.1), roundedRect(CANOPY.width - 0.8, CANOPY.depth - 0.8, CANOPY.radius - 0.4), 0.25)
const grassGeometry = ring(grassOuter, deckOuter, GRASS.bedHeight)

const ledGeometry = new THREE.BoxGeometry(LED.width, LED.height, LED.depth)

type Box = {
  position: [number, number, number]
  scale: [number, number, number]
  rotation?: [number, number, number]
}

function trussBeams(spacing: number): Box[] {
  if (spacing <= 0) return []
  const y = CANOPY.bottom - 0.5
  const beams: Box[] = []
  const halfWidth = CANOPY.width / 2 - 2
  const halfDepth = CANOPY.depth / 2 - 2
  for (let x = -halfWidth; x <= halfWidth; x += spacing) {
    beams.push({ position: [x, y, 0], scale: [0.25, 0.9, halfDepth * 2] })
  }
  for (let z = -halfDepth; z <= halfDepth; z += spacing) {
    beams.push({ position: [0, y, z], scale: [halfWidth * 2, 0.9, 0.25] })
  }
  return beams
}

/** Lattice legs, matching the open towers in nest_526_0004. */
function towerLattice(x: number, z: number, bottom: number, height: number, braces: boolean): Box[] {
  const half = TOWER_WIDTH / 2
  const chord = 0.18
  const parts: Box[] = [-1, 1].flatMap((sx) =>
    [-1, 1].map((sz) => ({
      position: [x + sx * half, bottom + height / 2, z + sz * half] as [number, number, number],
      scale: [chord, height, chord] as [number, number, number],
    })),
  )
  if (!braces) {
    // No lattice: a thin core keeps the silhouette solid without the instances.
    parts.push({ position: [x, bottom + height / 2, z], scale: [TOWER_WIDTH * 0.8, height, TOWER_WIDTH * 0.8] })
    return parts
  }
  const step = TOWER_WIDTH * 1.15
  const diagonal = Math.hypot(TOWER_WIDTH, step)
  const angle = Math.atan2(step, TOWER_WIDTH)
  for (let level = 0; bottom + (level + 1) * step <= bottom + height; level += 1) {
    const y = bottom + (level + 0.5) * step
    const flip = level % 2 ? 1 : -1
    for (const side of [-1, 1]) {
      parts.push({ position: [x, y, z + side * half], scale: [diagonal, 0.07, 0.07], rotation: [0, 0, angle * flip] })
      parts.push({ position: [x + side * half, y, z], scale: [0.07, 0.07, diagonal], rotation: [angle * flip, 0, 0] })
      parts.push({ position: [x, y - step / 2, z + side * half], scale: [TOWER_WIDTH, 0.08, 0.08] })
      parts.push({ position: [x + side * half, y - step / 2, z], scale: [0.08, 0.08, TOWER_WIDTH] })
    }
  }
  return parts
}

/** Hung line arrays in front of the LED faces (nest_526_0004, nest_226_0001). */
function lineArrays(): Box[] {
  const cabinets = 11
  const parts: Box[] = []
  for (const x of [-13, 13]) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < cabinets; i += 1) {
        const curl = (i / (cabinets - 1)) ** 2 * 0.5
        parts.push({
          position: [x, CANOPY.bottom - 3 - i * 0.62, side * (LED.depth / 2 + 1.1 + curl * 0.7)],
          scale: [1.5, 0.56, 1],
          rotation: [side * curl, 0, 0],
        })
      }
    }
  }
  return parts
}

/** Low flight cases and wedges along the field edge of the grass (nest_526_0004). */
function fieldCases(): Box[] {
  const parts: Box[] = []
  const height = FLOOR_PROP_MAX_HEIGHT - GRASS.bedHeight
  for (let x = -26; x <= 26; x += 6.5) {
    // Nothing directly in front of the centre-line 贴脸 seats.
    if (x === 0) continue
    for (const side of [-1, 1]) {
      parts.push({ position: [x, GRASS.bedHeight + height / 2, side * (GRASS.depth / 2 - 2.2)], scale: [1.7, height, 1.1] })
    }
  }
  return parts
}

function BoxInstances({ boxes, castShadow = false, children }: { boxes: Box[]; castShadow?: boolean; children: React.ReactNode }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const matrix = new THREE.Matrix4()
    const rotation = new THREE.Quaternion()
    const euler = new THREE.Euler()
    boxes.forEach((box, index) => {
      rotation.setFromEuler(euler.set(...(box.rotation ?? [0, 0, 0])))
      matrix.compose(new THREE.Vector3(...box.position), rotation, new THREE.Vector3(...box.scale))
      ref.current!.setMatrixAt(index, matrix)
    })
    ref.current!.instanceMatrix.needsUpdate = true
  }, [boxes])
  return (
    <instancedMesh key={boxes.length} ref={ref} args={[undefined, undefined, boxes.length]} frustumCulled={false} castShadow={castShadow}>
      <boxGeometry />
      {children}
    </instancedMesh>
  )
}

type Lamp = { x: number; y: number; z: number; color: THREE.Color }

/** One draw call for every lamp; soft sprites still read as lamps without bloom. */
function Lamps({ lamps, size, map }: { lamps: Lamp[]; size: number; map: THREE.Texture }) {
  const geometry = useMemo(() => {
    const next = new THREE.BufferGeometry()
    next.setAttribute('position', new THREE.Float32BufferAttribute(lamps.flatMap((l) => [l.x, l.y, l.z]), 3))
    next.setAttribute('color', new THREE.Float32BufferAttribute(lamps.flatMap((l) => l.color.toArray() as number[]), 3))
    return next
  }, [lamps])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <points geometry={geometry} frustumCulled={false}>
      <pointsMaterial
        map={map}
        size={size}
        sizeAttenuation
        vertexColors
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
        fog={false}
      />
    </points>
  )
}

const BULB_COLORS = [new THREE.Color(2.4, 2.3, 2), new THREE.Color(1, 2, 2.8), new THREE.Color(1.8, 1.1, 2.8)]
/** The canopy's rainbow rim chain (nest_226_0003, nest_317_0004): runs of one colour. */
const RIM_COLORS = ['#ff2d55', '#ff8a1f', '#ffd93b', '#3dff7e', '#2ec9ff', '#5a63ff', '#d94dff'].map((hex) => new THREE.Color(hex).multiplyScalar(2.6))
const RIM_RUN = 4

function perimeterLamps(shape: THREE.Shape, count: number, y: number, palette: THREE.Color[] = BULB_COLORS, run = 1): Lamp[] {
  return shape
    .getSpacedPoints(count)
    .slice(0, count)
    .map((point, index) => ({ x: point.x, y, z: -point.y, color: palette[Math.floor(index / run) % palette.length]! }))
}

/** Evenly spaced points around the canopy rim, where the moving heads hang. */
function rimFixtures(count: number) {
  return canopyOuter
    .getSpacedPoints(count)
    .slice(0, count)
    .map((point) => ({ x: point.x * 0.96, z: -point.y * 0.96 }))
}

function underCanopyLamps(rows: number): Lamp[] {
  const lamps: Lamp[] = []
  const color = new THREE.Color(2.2, 2.1, 2.5)
  for (let r = 0; r < rows; r += 1) {
    const z = -CANOPY.depth / 2 + 3 + (r * (CANOPY.depth - 6)) / Math.max(rows - 1, 1)
    for (let x = -CANOPY.width / 2 + 3; x <= CANOPY.width / 2 - 3; x += 3) {
      lamps.push({ x, y: CANOPY.bottom - 1.2, z, color })
    }
  }
  return lamps
}

/** Grass colour is baked per tuft (root dark, tips lit, show light near the deck): no lights. */
function Grass({ count }: { count: number }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const geometry = useMemo(() => {
    const positions: number[] = []
    const colors: number[] = []
    const normals: number[] = []
    for (let blade = 0; blade < 5; blade += 1) {
      const angle = (blade / 5) * Math.PI * 2 + blade
      const dx = Math.cos(angle)
      const dz = Math.sin(angle)
      const lean = 0.18 + (blade % 3) * 0.1
      positions.push(-dz * 0.07, 0, dx * 0.07, dz * 0.07, 0, -dx * 0.07, dx * lean, 1, dz * lean)
      colors.push(0.28, 0.28, 0.28, 0.28, 0.28, 0.28, 1, 1, 1)
      normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0)
    }
    const next = new THREE.BufferGeometry()
    next.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    next.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    next.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    return next
  }, [])
  useEffect(() => () => geometry.dispose(), [geometry])

  useLayoutEffect(() => {
    const random = seededRandom(303)
    const matrix = new THREE.Matrix4()
    const rotation = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    const color = new THREE.Color()
    const green = new THREE.Color('#3f7a2e')
    const wash = new THREE.Color('#6d7dff')
    const violet = new THREE.Color('#b05cff')
    let placed = 0
    while (placed < count) {
      const x = (random() - 0.5) * GRASS.width
      const z = (random() - 0.5) * GRASS.depth
      const toEdge = roundedRectDistance(x, z, GRASS.width, GRASS.depth, GRASS.radius)
      const toDeck = roundedRectDistance(x, z, DECK.width, DECK.depth, DECK.radius)
      if (toEdge > -0.2 || toDeck < 0.1) continue
      const height = GRASS.bladeHeight * (0.65 + random() * 0.6)
      rotation.setFromAxisAngle(up, random() * Math.PI * 2)
      matrix.compose(new THREE.Vector3(x, GRASS.bedHeight, z), rotation, new THREE.Vector3(height, height, height))
      ref.current!.setMatrixAt(placed, matrix)
      const nearDeck = Math.max(0, 1 - toDeck / 7)
      const pool = 0.5 + 0.5 * Math.sin(x * 0.31 + Math.cos(z * 0.23) * 2.4)
      color.copy(green).multiplyScalar(0.45 + random() * 0.4)
      color.lerp(pool > 0.72 ? violet : wash, nearDeck * 0.55 + pool * 0.16)
      ref.current!.setColorAt(placed, color)
      placed += 1
    }
    ref.current!.instanceMatrix.needsUpdate = true
    if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true
  }, [count])

  return (
    <instancedMesh key={count} ref={ref} args={[geometry, undefined, count]} frustumCulled={false}>
      <meshBasicMaterial vertexColors side={THREE.DoubleSide} />
    </instancedMesh>
  )
}

function Haze({ count, map }: { count: number; map: THREE.Texture }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const puffs = useMemo(() => {
    const random = seededRandom(909)
    return Array.from({ length: count }, (_, index) => {
      const angle = random() * Math.PI * 2
      // Every third puff hangs around the LED volume, where the photos show beams cutting haze.
      const high = index % 3 === 2
      return {
        x: Math.cos(angle) * (high ? 18 + random() * 10 : 24 + random() * 16),
        y: high ? 16 + random() * 10 : 4 + random() * 10,
        z: Math.sin(angle) * (high ? 13 + random() * 8 : 18 + random() * 14),
        size: high ? 22 + random() * 14 : 16 + random() * 14,
        phase: random() * Math.PI * 2,
      }
    })
  }, [count])
  const color = useMemo(() => new THREE.Color('#7f8dff'), [])
  const base = useMemo(() => new THREE.Color('#7f8dff'), [])
  const scratch = useMemo(() => ({ matrix: new THREE.Matrix4(), position: new THREE.Vector3(), scale: new THREE.Vector3() }), [])

  useFrame(({ camera, clock }) => {
    if (!ref.current) return
    const t = clock.elapsedTime
    // Haze picks up the current wash, but keeps half its own blue so it never goes flat red.
    showColor(t, color).lerp(base, 0.5)
    puffs.forEach((puff, index) => {
      scratch.position.set(puff.x + Math.sin(t * 0.09 + puff.phase) * 2.4, puff.y, puff.z)
      scratch.scale.setScalar(puff.size)
      scratch.matrix.compose(scratch.position, camera.quaternion, scratch.scale)
      ref.current!.setMatrixAt(index, scratch.matrix)
    })
    ref.current.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh key={count} ref={ref} args={[undefined, undefined, count]} frustumCulled={false}>
      <planeGeometry />
      <meshBasicMaterial map={map} color={color} transparent opacity={0.1} depthWrite={false} blending={THREE.AdditiveBlending} fog={false} />
    </instancedMesh>
  )
}

/** Fan beams from the canopy rim and underside (nest_801_0006, nest_226_0001). */
function Beams({ count, map }: { count: number; map: THREE.Texture }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const geometry = useMemo(() => {
    const next = new THREE.CylinderGeometry(2.6, 0.07, 42, 10, 1, true)
    next.translate(0, 21, 0)
    return next
  }, [])
  useEffect(() => () => geometry.dispose(), [geometry])

  const fixtures = useMemo(() => {
    const points = canopyOuter.getSpacedPoints(count).slice(0, count)
    return points.map((point, index) => ({
      origin: new THREE.Vector3(point.x * 0.9, CANOPY.bottom + (index % 2 ? CANOPY.height : -1), -point.y * 0.9),
      up: index % 2 === 1,
      phase: index * 1.7,
    }))
  }, [count])

  useLayoutEffect(() => {
    const palette = [new THREE.Color('#dfe6ff'), new THREE.Color('#6f8cff'), new THREE.Color('#b78cff')]
    fixtures.forEach((_, index) => ref.current!.setColorAt(index, palette[index % palette.length]!))
    if (ref.current!.instanceColor) ref.current!.instanceColor.needsUpdate = true
  }, [fixtures])

  const scratch = useMemo(() => ({ matrix: new THREE.Matrix4(), euler: new THREE.Euler(), rotation: new THREE.Quaternion(), scale: new THREE.Vector3(1, 1, 1) }), [])

  useFrame(({ clock }) => {
    if (!ref.current) return
    const t = clock.elapsedTime
    fixtures.forEach((fixture, index) => {
      const sway = Math.sin(t * 0.32 + fixture.phase) * 0.28
      const spread = Math.atan2(fixture.origin.x, 60)
      const tilt = Math.atan2(fixture.origin.z, 60)
      // Beams hang from the fixture: the upward ones tip back over, the rest point down and out.
      scratch.euler.set(fixture.up ? tilt + sway * 0.6 : Math.PI - tilt * 2 - sway * 0.5, 0, -spread * (fixture.up ? 1 : 2))
      scratch.rotation.setFromEuler(scratch.euler)
      // Downward beams stop short of the field so they read as air, not as bars across the LED.
      scratch.scale.set(1, fixture.up ? 1 : 0.55, 1)
      scratch.matrix.compose(fixture.origin, scratch.rotation, scratch.scale)
      ref.current!.setMatrixAt(index, scratch.matrix)
    })
    ref.current.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh key={count} ref={ref} args={[geometry, undefined, count]} frustumCulled={false}>
      <meshBasicMaterial map={map} transparent opacity={0.065} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} fog={false} />
    </instancedMesh>
  )
}

/** Wash colours the Nest show cycles through: deep blue, red, violet, cyan. */
const SHOW_COLORS = ['#2d63ff', '#ff2448', '#8f4bff', '#25c4ff'].map((hex) => new THREE.Color(hex))
const SHOW_HOLD_SECONDS = 9

/** Holds each wash, then blends to the next over the last third of its slot. */
function showColor(time: number, out: THREE.Color) {
  const slot = (time / SHOW_HOLD_SECONDS) % SHOW_COLORS.length
  const index = Math.floor(slot)
  const blend = THREE.MathUtils.smoothstep(slot - index, 0.66, 1)
  return out.copy(SHOW_COLORS[index]!).lerp(SHOW_COLORS[(index + 1) % SHOW_COLORS.length]!, blend)
}

/**
 * Tight fans from the rim moving heads (nest_801_0006, nest_526_0001): every
 * beam is two crossed quads in one geometry, swayed in the vertex shader, so
 * the whole rig is a single draw call on every tier.
 */
function FanBeams({ count }: { count: number }) {
  const { geometry, material } = useMemo(() => {
    const position: number[] = []
    const direction: number[] = []
    const side: number[] = []
    const along: number[] = []
    const across: number[] = []
    const phase: number[] = []
    const index: number[] = []
    let vertex = 0
    rimFixtures(count).forEach(({ x, z }, i) => {
      const out = new THREE.Vector3(x, 0, z).normalize()
      const length = 52 + 14 * Math.sin(i * 2.3)
      const fan = (i % 3) - 1
      const dir = new THREE.Vector3(out.x * 0.62 - out.z * fan * 0.25, -0.78, out.z * 0.62 + out.x * fan * 0.25).normalize().multiplyScalar(length)
      const tangent = new THREE.Vector3(-out.z, 0, out.x)
      for (const axis of [tangent, new THREE.Vector3(0, 0, 0).crossVectors(tangent, dir).normalize()]) {
        for (const [t, e] of [[0, -1], [0, 1], [1, -1], [1, 1]] as const) {
          position.push(x, CANOPY.bottom - 0.85, z)
          direction.push(dir.x, dir.y, dir.z)
          side.push(axis.x * e, axis.y * e, axis.z * e)
          along.push(t)
          across.push(e)
          phase.push(i * 0.61)
        }
        index.push(vertex, vertex + 1, vertex + 2, vertex + 1, vertex + 3, vertex + 2)
        vertex += 4
      }
    })
    const next = new THREE.BufferGeometry()
    next.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    next.setAttribute('aDir', new THREE.Float32BufferAttribute(direction, 3))
    next.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 3))
    next.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1))
    next.setAttribute('aAcross', new THREE.Float32BufferAttribute(across, 1))
    next.setAttribute('aPhase', new THREE.Float32BufferAttribute(phase, 1))
    next.setIndex(index)
    const shader = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color() } },
      vertexShader: /* glsl */ `
        attribute vec3 aDir; attribute vec3 aSide; attribute float aAlong, aAcross, aPhase;
        uniform float uTime; varying float vAlong, vAcross;
        void main() {
          vAlong = aAlong; vAcross = aAcross;
          float a = sin(uTime * 0.5 + aPhase) * 0.22, c = cos(a), s = sin(a);
          vec3 d = vec3(aDir.x * c - aDir.z * s, aDir.y, aDir.x * s + aDir.z * c);
          vec3 p = position + d * aAlong + aSide * (0.08 + aAlong * 2.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying float vAlong, vAcross;
        void main() {
          float edge = 1.0 - abs(vAcross);
          gl_FragColor = vec4(uColor, pow(1.0 - vAlong, 1.5) * smoothstep(0.0, 0.14, vAlong) * edge * edge * 0.24);
        }`,
    })
    return { geometry: next, material: shader }
  }, [count])
  useEffect(() => () => {
    geometry.dispose()
    material.dispose()
  }, [geometry, material])

  useFrame(({ clock }) => {
    material.uniforms.uTime!.value = clock.elapsedTime
    // Fans run a beat ahead of the floor wash and stay paler, like the white-cored beams in the photos.
    showColor(clock.elapsedTime + 2, material.uniforms.uColor!.value).lerp(WHITE, 0.35)
  })
  return <mesh geometry={geometry} material={material} frustumCulled={false} />
}

const WHITE = new THREE.Color('#ffffff')

/** Light raked across the field from the stage, between the grass edge and the stands. */
function FieldRays() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color() } },
        vertexShader: /* glsl */ `
          varying vec2 vPos;
          void main() { vPos = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform float uTime; uniform vec3 uColor; varying vec2 vPos;
          void main() {
            float r = length(vPos), a = atan(vPos.y, vPos.x);
            float rays = pow(0.5 + 0.5 * sin(a * 44.0 + sin(a * 7.0) * 3.0 + uTime * 0.22), 6.0)
                       + 0.35 * pow(0.5 + 0.5 * sin(a * 15.0 - uTime * 0.17), 3.0);
            float band = smoothstep(${(GRASS.depth / 2).toFixed(1)}, ${(GRASS.depth / 2 + 12).toFixed(1)}, r) * smoothstep(88.0, 50.0, r);
            gl_FragColor = vec4(uColor, rays * band * 0.3);
          }`,
      }),
    [],
  )
  useEffect(() => () => material.dispose(), [material])
  useFrame(({ clock }) => {
    material.uniforms.uTime!.value = clock.elapsedTime
    showColor(clock.elapsedTime, material.uniforms.uColor!.value)
  })
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]} material={material} renderOrder={1}>
      <circleGeometry args={[88, 96]} />
    </mesh>
  )
}

type LedPhotos ={ faces: Record<'front' | 'right' | 'back' | 'left', THREE.Texture>; imag: THREE.Texture[]; all: THREE.Texture[] }

/**
 * Real show photos baked by scripts/bake_led_textures.py. Screens stay black
 * until the set arrives, and the previous tier's set stays up during a change.
 */
function useLedPhotos(kitId: string, size: number, photos: 2 | 4, anisotropy: number) {
  const [loaded, setLoaded] = useState<LedPhotos | null>(null)
  const current = useRef<LedPhotos | null>(null)

  useEffect(() => {
    let cancelled = false
    const loader = new THREE.TextureLoader()
    const names = {
      front: 'front',
      right: 'right',
      back: photos === 4 ? 'back' : 'front',
      left: photos === 4 ? 'left' : 'right',
    }
    const imagNames = (photos === 4 ? ['imag1', 'imag2', 'imag3', 'imag4'] : ['imag1', 'imag2'])
    const unique = [...new Set([...Object.values(names), ...imagNames])]
    Promise.all(unique.map((name) => loader.loadAsync(`${import.meta.env.BASE_URL}stage/${kitId}/led/${size}/${name}.webp`)))
      .then((textures) => {
        textures.forEach((texture) => {
          texture.colorSpace = THREE.SRGBColorSpace
          texture.anisotropy = anisotropy
        })
        if (cancelled) {
          textures.forEach((texture) => texture.dispose())
          return
        }
        const byName = (name: string) => textures[unique.indexOf(name)]!
        current.current?.all.forEach((texture) => texture.dispose())
        current.current = {
          faces: { front: byName(names.front), right: byName(names.right), back: byName(names.back), left: byName(names.left) },
          imag: imagNames.map(byName),
          all: textures,
        }
        setLoaded(current.current)
      })
      .catch((error) => console.warn('LED photos failed to load', error))
    return () => {
      cancelled = true
    }
  }, [kitId, size, photos, anisotropy])

  useEffect(() => () => current.current?.all.forEach((texture) => texture.dispose()), [])
  return loaded
}

/** Keyed on the texture: three only recompiles a map-less material when it is replaced. */
function ScreenMaterial({ map, attach }: { map: THREE.Texture | undefined; attach?: string }) {
  return <meshBasicMaterial key={map?.uuid ?? 'dark'} attach={attach} map={map ?? null} color={map ? [1.06,1.12,1.24] : '#05060b'} toneMapped={false} />
}

/** Low tier keeps one screen per diagonal instead of all four. */
const IMAG_SLOTS: { sx: number; sz: number; onTwo: boolean }[] = [
  { sx: -1, sz: 1, onTwo: true },
  { sx: 1, sz: 1, onTwo: false },
  { sx: 1, sz: -1, onTwo: true },
  { sx: -1, sz: -1, onTwo: false },
]

function ImagScreen({ x, z, map }: { x: number; z: number; map: THREE.Texture | undefined }) {
  const rotation = Math.atan2(-x * 0.5, z)
  const center = IMAG.bottom + IMAG.height / 2
  return (
    <group position={[x, 0, z]} rotation={[0, rotation, 0]}>
      <mesh position={[0, center, -0.5]} castShadow>
        <boxGeometry args={[IMAG.width + 0.6, IMAG.height + 0.6, 0.8]} />
        <meshStandardMaterial color="#0c0e14" roughness={0.6} metalness={0.3} />
      </mesh>
      <mesh position={[0, center, -0.05]}>
        <planeGeometry args={[IMAG.width, IMAG.height]} />
        <ScreenMaterial map={map} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (IMAG.width / 2 + 0.18), center, 0]}>
          <boxGeometry args={[0.16, IMAG.height, 0.16]} />
          <meshBasicMaterial color={[2.4, 1.9, 3]} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}

export function SharedStage({ kitId, quality }: { kitId: 'joker_xue_2026'; quality: QualitySettings }) {
  const photos = useLedPhotos(kitId, quality.ledTexture, quality.ledPhotos, quality.anisotropy)
  const imagSlots = useMemo(() => IMAG_SLOTS.filter((slot) => quality.imagScreens === 4 || slot.onTwo), [quality.imagScreens])
  const textures = useMemo(() => {
    return {
      plate: deckPlateTexture(quality.anisotropy),
      fascia: fasciaTexture(quality.anisotropy),
      deckGlow: deckGlowTexture(DECK.width, DECK.depth, LED.width, LED.depth),
      contact: contactShadowTexture(GRASS.width, GRASS.depth, DECK.width + 1, DECK.depth + 1),
      grassBed: grassBedTexture(quality.anisotropy),
      glow: glowSpriteTexture(),
      haze: hazeSpriteTexture(),
      beam: beamTexture(),
    }
  }, [quality.anisotropy])
  useEffect(() => () => Object.values(textures).forEach((texture) => texture.dispose()), [textures])

  const steel = useMemo(() => {
    const towerX = LED.width / 2 - 3
    const towerZ = LED.depth / 2 - 3
    const towerHeight = CANOPY.bottom - DECK.height
    const legs = [-1, 1].flatMap((sx) =>
      [-1, 1].flatMap((sz) => towerLattice(sx * towerX, sz * towerZ, DECK.height, towerHeight, quality.towerBraces)),
    )
    const heads = quality.fixtureHeads > 0
      ? rimFixtures(quality.fixtureHeads).map(({ x, z }): Box => ({ position: [x, CANOPY.bottom - 0.42, z], scale: [0.7, 0.85, 0.7] }))
      : []
    return [...legs, ...trussBeams(quality.truss), ...lineArrays(), ...heads]
  }, [quality.truss, quality.towerBraces, quality.fixtureHeads])
  const cases = useMemo(fieldCases, [])

  const ledEdges = useMemo<Box[]>(() => {
    const t = 0.16
    const hw = LED.width / 2 + 0.04
    const hd = LED.depth / 2 + 0.04
    const edges: Box[] = []
    const cy = LED.bottom + LED.height / 2
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) edges.push({ position: [sx * hw, cy, sz * hd], scale: [t, LED.height, t] })
    for (const y of [LED.bottom, LED.bottom + LED.height]) {
      for (const sz of [-1, 1]) edges.push({ position: [0, y, sz * hd], scale: [LED.width, t, t] })
      for (const sx of [-1, 1]) edges.push({ position: [sx * hw, y, 0], scale: [t, t, LED.depth] })
    }
    return edges
  }, [])

  const lamps = useMemo(() => {
    const rows = quality.bulbs >= 100 ? 5 : quality.bulbs >= 60 ? 3 : 2
    return [
      ...perimeterLamps(canopyOuter, quality.bulbs, CANOPY.bottom + CANOPY.height + 0.2, RIM_COLORS, RIM_RUN),
      ...underCanopyLamps(rows),
    ]
  }, [quality.bulbs])
  const deckLamps = useMemo(() => perimeterLamps(deckOuter, quality.bulbs, DECK.height + 0.35), [quality.bulbs])

  return (
    <group>
      <mesh geometry={grassGeometry} receiveShadow>
        <meshStandardMaterial map={textures.grassBed} roughness={1} emissive="#ffffff" emissiveMap={textures.grassBed} emissiveIntensity={0.5} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, GRASS.bedHeight + 0.02, 0]}>
        <planeGeometry args={[GRASS.width, GRASS.depth]} />
        <meshBasicMaterial map={textures.contact} transparent depthWrite={false} fog={false} />
      </mesh>
      {quality.grassTufts > 0 ? <Grass count={quality.grassTufts} /> : null}

      <mesh geometry={deckRingGeometry} castShadow receiveShadow>
        <meshStandardMaterial attach="material-0" color="#2a2d36" map={textures.plate} roughnessMap={textures.plate} roughness={0.62} metalness={0.72} envMapIntensity={0.1} />
        <meshStandardMaterial attach="material-1" map={textures.fascia} roughness={0.7} metalness={0.2} envMapIntensity={0.25} />
      </mesh>
      <mesh geometry={deckFloorGeometry} receiveShadow>
        {/* Polished show floor: the LED spill is baked, the probe adds real sheen. */}
        <meshStandardMaterial key={photos?.faces.front.uuid} onBeforeCompile={polish(photos?.faces.front ?? textures.deckGlow)} color="#0c0c14" metalness={0.66} roughness={0.48} roughnessMap={textures.plate} envMapIntensity={0.055} emissive="#ffffff" emissiveMap={textures.deckGlow} emissiveIntensity={0.045} />
      </mesh>
      <mesh geometry={deckRimGeometry} position={[0, DECK.height, 0]}>
        <meshBasicMaterial color={[0.9, 1.3, 2]} toneMapped={false} />
      </mesh>

      {[0,1,2,3].map(i=><group key={i} rotation={[0,i*Math.PI/2,0]}><FollowSpots /></group>)}
      <pointLight position={[0,5,1]} intensity={12} distance={8} color="#ffe3cc" />
      <pointLight position={[0,4,-2]} intensity={9} distance={9} color="#729cff" />
      {[-1,1].flatMap(x=>[-1,1].map(z=>
        <group key={x+','+z} position={[x*14,6.2,z*6]} rotation={[0,Math.atan2(-x,-z),0]}>
          <mesh>
            <planeGeometry args={[3.1,7.48]} />
            <ScreenMaterial map={photos?.imag[x===z?0:1]} />
          </mesh>
          {[-1,1].map(side=><mesh key={side} position={[side*1.75,0,0]}>
            <boxGeometry args={[.085,7.48,.085]} />
            <meshBasicMaterial color={[.56,.84,2]} />
          </mesh>)}
        </group>))}
      <BoxInstances boxes={steel} castShadow>
        <meshStandardMaterial envMapIntensity={.36} color="#424451" metalness={0.84} roughness={0.82} roughnessMap={textures.plate} />
      </BoxInstances>
      <BoxInstances boxes={cases} castShadow>
        <meshStandardMaterial color="#101218" metalness={0.2} roughness={0.7} />
      </BoxInstances>

      <mesh geometry={ledGeometry} position={[0, LED.bottom + LED.height / 2, 0]} castShadow>
        <ScreenMaterial attach="material-0" map={photos?.faces.right} />
        <ScreenMaterial attach="material-1" map={photos?.faces.left} />
        <meshStandardMaterial attach="material-2" color="#0a0c12" roughness={0.6} metalness={0.3} />
        <meshStandardMaterial attach="material-3" color="#0a0c14" emissive="#1c2a66" emissiveIntensity={0.35} roughness={0.5} metalness={0.3} />
        <ScreenMaterial attach="material-4" map={photos?.faces.front} />
        <ScreenMaterial attach="material-5" map={photos?.faces.back} />
      </mesh>
      <BoxInstances boxes={ledEdges}>
        <meshBasicMaterial color={[1.7, 1.7, 2]} toneMapped={false} />
      </BoxInstances>

      <mesh geometry={canopyGeometry} position={[0, CANOPY.bottom, 0]} castShadow>
        <meshStandardMaterial envMapIntensity={.22} color="#292933" metalness={0.81} roughness={0.88} roughnessMap={textures.plate} />
      </mesh>
      <mesh geometry={canopyRimGeometry} position={[0, CANOPY.bottom, 0]}>
        <meshBasicMaterial color={[2.2, 1.7, 3]} toneMapped={false} />
      </mesh>
      <mesh geometry={canopyRimGeometry} position={[0, CANOPY.bottom + CANOPY.height - 0.25, 0]}>
        <meshBasicMaterial color={[1.4, 1.9, 3]} toneMapped={false} />
      </mesh>

      {imagSlots.map((slot, index) => (
        <ImagScreen key={`${slot.sx}:${slot.sz}`} x={slot.sx * IMAG.x} z={slot.sz * IMAG.z} map={photos?.imag[index % photos.imag.length]} />
      ))}

      <Lamps lamps={lamps} size={1.05} map={textures.glow} />
      <Lamps lamps={deckLamps} size={0.5} map={textures.glow} />
      {quality.beams > 0 ? <Beams count={quality.beams} map={textures.beam} /> : null}
      {quality.fanBeams > 0 ? <FanBeams count={quality.fanBeams} /> : null}
      {quality.fieldRays ? <FieldRays /> : null}
      {quality.hazeCards > 0 ? <Haze count={quality.hazeCards} map={textures.haze} /> : null}
    </group>
  )
}

/** Crossed curtains of light. Each ribbon widens and fades toward the deck. */
function FollowSpots() {
  const material = useRef<THREE.ShaderMaterial>(null)
  useFrame(({clock}) => {
    if(material.current) material.current.uniforms.time.value = clock.elapsedTime
  })
  const uniforms = useMemo(()=>({time:{value:0}}),[])
  return <mesh position={[0,6.18,0]} frustumCulled={false}>
    <planeGeometry args={[1,1,1,1]} />
    <shaderMaterial ref={material} uniforms={uniforms} transparent side={THREE.DoubleSide}
      depthWrite={false} blending={THREE.AdditiveBlending}
      vertexShader={`
        varying vec2 v;
        uniform float time;
        void main(){
          v=uv;
          vec3 p = position;
          p.y *= 7.55;
          p.x *= mix(4.6,.45,v.y);
          p.x += mix(sin(time*.47)*.65,6.,v.y);
          p.z = -v.y*4.;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        }`}
      fragmentShader={`
        varying vec2 v;
        void main(){
          float a=pow(max(0.,sin(v.x*3.14159)),3.)*(.05+.32*v.y*v.y);
          gl_FragColor=vec4(.52,.68,1.,a);
        }`}/>
  </mesh>
}

// Approximate the suspended screen's reflection with a ray-box intersection.
// No second scene render or offscreen framebuffer is needed on mobile.
function polish(screen: THREE.Texture) {
  return (shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.uniforms.screenPhoto = { value: screen }
    shader.vertexShader = 'varying vec3 deckPoint;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n deckPoint = position;')
    shader.fragmentShader = 'varying vec3 deckPoint; uniform sampler2D screenPhoto;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', `
      vec2 p = deckPoint.xz;
      vec3 ray = reflect(normalize(deckPoint-cameraPosition),vec3(0.,1.,0.));
      vec2 hit = (sign(ray.xz)*vec2(18.,10.)-p)/(ray.xz+vec2(.00001));
      vec3 q = deckPoint+ray*min(hit.x,hit.y);
      float u = hit.x<hit.y ? q.z/20. : q.x/36.;
      float v = (q.y-10.)/13.;
      float grain = fract(sin(dot(floor(p*vec2(75.,220.)),vec2(32.7,17.1)))*438.41);
      vec3 led = texture2D(screenPhoto,vec2(.5+u,v+grain*.018),2.).rgb;
      outgoingLight *= .38;
      outgoingLight += led*.24*smoothstep(-.06,.06,v)*(1.-smoothstep(.94,1.06,v));
      vec2 seam = abs(fract(p/1.5+.5)-.5);
      vec2 line = 1.-smoothstep(vec2(0.),fwidth(p)*.7+.0018,seam);
      outgoingLight *= .84+.16*grain-.38*max(line.x,line.y);
      float r = length(p);
      outgoingLight += vec3(.21,.19,.26)*(1.-smoothstep(.5,1.45,r))*(.8+grain*.2);
      float shadow = length((p-vec2(0.,.04))*vec2(1.,1.8));
      outgoingLight *= .035+.965*smoothstep(.2,.62,shadow);
      #include <opaque_fragment>`)
  }
}

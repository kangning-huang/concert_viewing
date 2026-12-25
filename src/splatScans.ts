import * as THREE from 'three'
import type { SeatPreset } from './App'

/**
 * Real 3D Gaussian scans of the Nest show, one per concert photo, predicted by
 * Apple SHARP (ml-sharp) and packed by scripts/pack_sharp_splats.py.
 *
 * SHARP is monocular: the file is what one photographer saw, in OpenCV camera
 * axes (+X right, +Y down, +Z forward) with the lens at the origin. It is
 * photographic from around that seat and empty behind the stage, so every
 * camera below is defined relative to the photographer, never freely.
 */
export type ScanId = 'live' | 'arch'

type Point = [x: number, y: number, z: number]

type Scan = {
  /** File stem in public/stage/3dgs. */
  file: string
  label: string
  /**
   * Placement, measured on the scan itself: middle of the LED box, height of the
   * field below the lens, heading of the LED's long face, how far the photo was
   * tilted down, and the scale that makes that face 36 units, as in SharedStage.
   */
  centre: [x: number, z: number]
  field: number
  yaw: number
  pitch: number
  scale: number
  /** Half extents of the photo as tangents: half its size over its focal length. */
  photo: { x: number; y: number }
  /** Seats in scan space. The photographer is at 0, 0, 0, so small eye offsets stay photographic. */
  views: Record<SeatPreset, { eye: Point; look: Point; zoom: number }>
}

export const SCANS: Record<ScanId, Scan> = {
  live: {
    file: 'stage_226_live',
    label: '演出现场',
    centre: [0.57, 17.2],
    field: 4.66,
    yaw: -0.6,
    pitch: 0,
    scale: 3.56,
    photo: { x: 720 / 1456.1, y: 540 / 1456.1 },
    views: {
      贴脸: { eye: [0.9, 0.7, 4.6], look: [1.15, 0.1, 15], zoom: 1 },
      黄金角: { eye: [0, 0, 0], look: [0, 0.75, 17], zoom: 1 },
      overview: { eye: [0, -0.2, -0.8], look: [0, 0.5, 17], zoom: 0.86 },
    },
  },
  arch: {
    file: 'stage_526_arch',
    label: '全景舞美',
    centre: [-0.2, 22],
    field: 3.65,
    yaw: -0.6,
    pitch: 0.065,
    scale: 2.58,
    photo: { x: 960 / 1985.7, y: 540 / 1985.7 },
    views: {
      贴脸: { eye: [0.8, 0.5, 5], look: [1, 0, 18], zoom: 1 },
      黄金角: { eye: [0, 0, 0], look: [0, 0, 20], zoom: 0.94 },
      overview: { eye: [0, -0.2, -0.8], look: [0, 0.1, 20], zoom: 0.82 },
    },
  },
}

const UP = new THREE.Vector3(0, 1, 0)
const RIGHT = new THREE.Vector3(1, 0, 0)
const FLIP = new THREE.Quaternion(1, 0, 0, 0)

/** OpenCV scan space -> stadium: flip Y and Z, square the LED to the stage, rest the field on y = 0. */
export function scanPlacement(id: ScanId) {
  const { centre, field, yaw, pitch, scale } = SCANS[id]
  const quaternion = new THREE.Quaternion()
    .setFromAxisAngle(UP, yaw)
    .multiply(new THREE.Quaternion().setFromAxisAngle(RIGHT, -pitch))
    .multiply(FLIP)
  const position = new THREE.Vector3(centre[0], field, centre[1]).applyQuaternion(quaternion).multiplyScalar(-scale)
  return { position, quaternion, scale }
}

const FOLDER = `${import.meta.env.BASE_URL}stage/3dgs/`

export function scanUrl(id: ScanId, detail: 'high' | 'mobile') {
  return `${FOLDER}${SCANS[id].file}_${detail}.splat`
}

export function surroundUrl(id: ScanId) {
  return `${FOLDER}${SCANS[id].file}_surround.png`
}

export type OrbitLimits = {
  /** Radians either side of the seat's own bearing. */
  azimuth: number
  polar: number
  /** Multiples of the seat's own distance. */
  near: number
  far: number
  /** How far the look-at point may be panned, in scene units. */
  pan: number
}

/**
 * How far the picture holds. One photo has no data for what the stage hid from it:
 * by 20 degrees off axis the LED corners bend and the towers smear, on both scans.
 */
const LIMITS: OrbitLimits = { azimuth: 0.2, polar: 0.07, near: 0.7, far: 1.08, pan: 3 }

/** Share of the photo's half-width that must stay visible on a narrow, portrait screen. */
const PORTRAIT_WIDTH = 0.6

/**
 * Where a seat puts the camera, framed so the photo fills the screen whatever
 * its shape. A portrait phone sees past the photo, above and below, into the surround.
 */
export function scanView(id: ScanId, seat: SeatPreset, aspect: number) {
  const { photo, scale, views } = SCANS[id]
  const { eye, look, zoom } = views[seat]
  const { position, quaternion } = scanPlacement(id)
  const place = (point: Point) => new THREE.Vector3(...point).multiplyScalar(scale).applyQuaternion(quaternion).add(position).toArray()
  const fill = Math.min(photo.y, photo.x / aspect)
  const tangent = Math.max(fill, (photo.x * PORTRAIT_WIDTH) / aspect) / zoom
  return { eye: place(eye), target: place(look), fov: THREE.MathUtils.radToDeg(2 * Math.atan(tangent)), limits: LIMITS }
}

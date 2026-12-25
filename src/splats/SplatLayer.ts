import * as THREE from 'three'
import { fragmentShader, fxVertexShader, stageVertexShader } from './glsl'
import type { ShowUniforms } from './show'

const FLOATS = 16
const SPLATS_PER_ROW = 256
/** 14-bit depth buckets: ~1 cm steps over a stage-sized range, and the counters fit in L1/L2. */
const BUCKETS = 1 << 14

export type Vec3 = readonly [number, number, number]

/** Which 180-degree turn a splat takes to face the camera. */
export const FIXED = 0
export const LONG_FACE = 1
export const SHORT_FACE = 2

/**
 * CPU-side splat list. Four RGBA32F texels per splat:
 *   surface  [xyz, kind] [Sxx Sxy Sxz Syy] [Syz Szz opacity A] [rgb, B]
 *   light    [origin, kind] [dir, along] [sigma long, sigma wide, opacity, phase] [rgb, param]
 */
export class SplatBuffer {
  data: Float32Array
  bias: Float32Array
  turn: Uint8Array
  count = 0

  constructor(capacity: number) {
    this.data = new Float32Array(capacity * FLOATS)
    this.bias = new Float32Array(capacity)
    this.turn = new Uint8Array(capacity)
  }

  private reserve() {
    if (this.count < this.bias.length) return
    const capacity = Math.max(64, this.bias.length * 2)
    const data = new Float32Array(capacity * FLOATS)
    data.set(this.data)
    const bias = new Float32Array(capacity)
    bias.set(this.bias)
    const turn = new Uint8Array(capacity)
    turn.set(this.turn)
    this.data = data
    this.bias = bias
    this.turn = turn
  }

  /**
   * Anisotropic Gaussian with orthonormal axes u, v (and u x v) and standard
   * deviations s. Stores Sigma = R S S^T R^T.
   * `bias` pulls a splat toward the camera in the sort only, for decals.
   */
  surface(
    kind: number, p: Vec3, u: Vec3, v: Vec3, s: Vec3, rgb: Vec3,
    opacity: number, a = 0, b = 0, bias = 0, turn = FIXED,
  ) {
    this.reserve()
    const n0 = u[1] * v[2] - u[2] * v[1]
    const n1 = u[2] * v[0] - u[0] * v[2]
    const n2 = u[0] * v[1] - u[1] * v[0]
    const su = s[0] * s[0]
    const sv = s[1] * s[1]
    const sn = s[2] * s[2]
    const d = this.data
    const o = this.count * FLOATS
    d[o] = p[0]; d[o + 1] = p[1]; d[o + 2] = p[2]; d[o + 3] = kind
    d[o + 4] = su * u[0] * u[0] + sv * v[0] * v[0] + sn * n0 * n0
    d[o + 5] = su * u[0] * u[1] + sv * v[0] * v[1] + sn * n0 * n1
    d[o + 6] = su * u[0] * u[2] + sv * v[0] * v[2] + sn * n0 * n2
    d[o + 7] = su * u[1] * u[1] + sv * v[1] * v[1] + sn * n1 * n1
    d[o + 8] = su * u[1] * u[2] + sv * v[1] * v[2] + sn * n1 * n2
    d[o + 9] = su * u[2] * u[2] + sv * v[2] * v[2] + sn * n2 * n2
    d[o + 10] = opacity; d[o + 11] = a
    d[o + 12] = rgb[0]; d[o + 13] = rgb[1]; d[o + 14] = rgb[2]; d[o + 15] = b
    this.bias[this.count] = bias
    this.turn[this.count] = turn
    this.count += 1
  }

  /** Axially symmetric light splat; the shader animates `dir` and builds Sigma from it. */
  light(
    kind: number, origin: Vec3, dir: Vec3, along: number, sigmaLong: number, sigmaWide: number,
    rgb: Vec3, opacity: number, phase = 0, param = 0,
  ) {
    this.reserve()
    this.data.set(
      [...origin, kind, ...dir, along, sigmaLong, sigmaWide, opacity, phase, ...rgb, param],
      this.count * FLOATS,
    )
    this.count += 1
  }
}

type LayerOptions = {
  uniforms: ShowUniforms
  renderOrder: number
  /** Order-independent additive light instead of sorted alpha blending. */
  additive?: boolean
}

/** One instanced draw call: a unit quad per splat, fetched through a sorted index attribute. */
export class SplatLayer {
  readonly mesh: THREE.Mesh
  readonly count: number
  private readonly buffer: SplatBuffer
  private readonly geometry: THREE.InstancedBufferGeometry
  private readonly material: THREE.ShaderMaterial
  private readonly texture: THREE.DataTexture
  private readonly index: THREE.InstancedBufferAttribute
  private readonly order: Uint32Array
  private readonly keys: Uint16Array
  private readonly distances: Float32Array
  private readonly starts = new Uint32Array(BUCKETS + 1)
  private readonly lastEye = new THREE.Vector3(Infinity, 0, 0)
  private lastTurn = 0
  private framesSinceSort = 1e6

  constructor(buffer: SplatBuffer, { uniforms, renderOrder, additive = false }: LayerOptions) {
    this.buffer = buffer
    this.count = buffer.count
    const rows = Math.max(1, Math.ceil(buffer.count / SPLATS_PER_ROW))
    const texels = new Float32Array(rows * SPLATS_PER_ROW * FLOATS)
    texels.set(buffer.data.subarray(0, buffer.count * FLOATS))
    this.texture = new THREE.DataTexture(texels, SPLATS_PER_ROW * 4, rows, THREE.RGBAFormat, THREE.FloatType)
    this.texture.needsUpdate = true

    this.order = Uint32Array.from({ length: buffer.count }, (_, i) => i)
    this.keys = new Uint16Array(buffer.count)
    this.distances = new Float32Array(buffer.count)
    this.index = new THREE.InstancedBufferAttribute(this.order, 1)
    this.index.setUsage(THREE.DynamicDrawUsage)

    this.geometry = new THREE.InstancedBufferGeometry()
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
    this.geometry.setIndex([0, 1, 2, 0, 2, 3])
    this.geometry.setAttribute('aIndex', this.index)
    this.geometry.instanceCount = buffer.count

    this.material = new THREE.ShaderMaterial({
      vertexShader: additive ? fxVertexShader : stageVertexShader,
      fragmentShader,
      defines: additive ? { ADDITIVE: '' } : {},
      uniforms: { ...uniforms, uData: { value: this.texture } },
      transparent: true,
      depthTest: true,
      depthWrite: false,
      premultipliedAlpha: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    })

    this.mesh = new THREE.Mesh(this.geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = renderOrder
    this.mesh.onBeforeRender = (renderer) => {
      // Splat sizes are in pixels of whatever is being drawn into (canvas or bloom target).
      const target = renderer.getRenderTarget()
      if (target) uniforms.uViewport.value.set(target.width, target.height)
      else renderer.getDrawingBufferSize(uniforms.uViewport.value)
      this.material.uniformsNeedUpdate = true
    }
  }

  /**
   * Back-to-front counting sort on distance from the eye. Distance, unlike view
   * depth, does not change when the camera only turns, so looking around from a
   * seat costs nothing. While the camera travels, sorts run at most once every
   * `interval` frames. `origin` offsets splats stored in local space.
   */
  sort(eye: THREE.Vector3, facing: THREE.Vector4, interval: number, origin: Vec3 = [0, 0, 0]) {
    this.framesSinceSort += 1
    const turn = facing.x * 2 + facing.y
    const turned = turn !== this.lastTurn
    const moved = this.lastEye.distanceToSquared(eye) > 0.02
    if (!turned && (!moved || this.framesSinceSort < interval)) return
    this.lastTurn = turn
    this.lastEye.copy(eye)
    this.framesSinceSort = 0

    const { data, bias, turn: turns } = this.buffer
    const { keys, distances, starts, order, count } = this
    const ex = eye.x - origin[0]
    const ey = eye.y - origin[1]
    const ez = eye.z - origin[2]
    let near = Infinity
    let far = -Infinity
    for (let i = 0, o = 0; i < count; i += 1, o += FLOATS) {
      const flip = turns[i] === LONG_FACE ? facing.x : turns[i] === SHORT_FACE ? facing.y : 1
      const dx = data[o]! * flip - ex
      const dy = data[o + 1]! - ey
      const dz = data[o + 2]! * flip - ez
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz) - bias[i]!
      distances[i] = distance
      if (distance < near) near = distance
      if (distance > far) far = distance
    }
    const scale = (BUCKETS - 1) / Math.max(far - near, 1e-6)
    starts.fill(0)
    for (let i = 0; i < count; i += 1) {
      const key = ((far - distances[i]!) * scale) | 0
      keys[i] = key
      starts[key + 1]! += 1
    }
    for (let b = 0; b < BUCKETS; b += 1) starts[b + 1]! += starts[b]!
    for (let i = 0; i < count; i += 1) order[starts[keys[i]!]!++] = i
    this.index.needsUpdate = true
  }

  /** Frees GPU memory; three uploads again if the layer is drawn later. */
  releaseGpu() {
    this.geometry.dispose()
    this.material.dispose()
    this.texture.dispose()
  }
}

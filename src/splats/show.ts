import * as THREE from 'three'

/**
 * Show clock shared by every splat pass and by the stadium wash light.
 *
 * Each scene is a look that recurs in the Nest photos (assets/refs/xhs/nest/):
 *   title  black LED, crimson 万兽之王 logotype   (nest_大对角_0001, nest_全集视角_0001)
 *   ocean  blue liquid light, white LED edges     (nest_226_0001, nest_皇帝位_0005)
 *   fire   gold flames climbing the LED           (nest_526_0001, nest_226_0010)
 *   neon   two rows of violet tiles, rainbow rim  (nest_801_0001, nest_917_0005)
 *   burst  red streaks from an off-centre flare   (nest_226_0004, nest_山顶_0007)
 */
type SceneLook = {
  wash: THREE.Color
  accent: THREE.Color
  /** Light leaving the LED box, 0..~1.4. */
  glow: number
  /** Beam strength per group: canopy rim down, canopy rim up, deck edge up. */
  beams: [number, number, number]
  /** White LED box edges. */
  frame: number
  embers: number
  confetti: number
  rainbow: number
  title: number
  figure: number
}

const look = (
  wash: string,
  accent: string,
  rest: Omit<SceneLook, 'wash' | 'accent'>,
): SceneLook => ({ wash: new THREE.Color(wash), accent: new THREE.Color(accent), ...rest })

/** Order matters: the index is the scene id used by ledColor() in glsl.ts. */
const SCENES: SceneLook[] = [
  look('#ff2038', '#ff9468', { glow: 0.5, beams: [0.35, 0.6, 0.8], frame: 0.1, embers: 0.9, confetti: 0, rainbow: 0, title: 1, figure: 0 }),
  look('#2f7dff', '#a9ecff', { glow: 1, beams: [0.9, 0.7, 0.6], frame: 1, embers: 0.12, confetti: 0, rainbow: 0, title: 0, figure: 1 }),
  look('#ff8420', '#ffd591', { glow: 0.95, beams: [0.5, 0.5, 0.9], frame: 0.3, embers: 1, confetti: 0, rainbow: 0, title: 0, figure: 0 }),
  look('#9440ff', '#ff86e4', { glow: 1, beams: [0.85, 1.1, 0.9], frame: 0.45, embers: 0.1, confetti: 1, rainbow: 1, title: 0, figure: 0 }),
  look('#ff1428', '#ffc9b8', { glow: 1.3, beams: [1.1, 1, 1], frame: 0.3, embers: 0.9, confetti: 0.2, rainbow: 0, title: 0, figure: 0 }),
]

const HOLD_SECONDS = 12
const BLEND_SECONDS = 2.4

/** One set of uniform objects, shared by reference across all splat materials. */
export function createShowUniforms() {
  return {
    uTime: { value: 0 },
    uSceneA: { value: 0 },
    uSceneB: { value: 1 },
    uMix: { value: 0 },
    uWash: { value: new THREE.Color() },
    uAccent: { value: new THREE.Color() },
    uGlow: { value: 1 },
    uBeams: { value: new THREE.Vector3() },
    uFrame: { value: 1 },
    uEmbers: { value: 0 },
    uConfetti: { value: 0 },
    uRainbow: { value: 0 },
    uTitle: { value: 0 },
    uFigure: { value: 0 },
    uBeat: { value: 0 },
    uViewport: { value: new THREE.Vector2(1, 1) },
    /** x: which long face looks at the camera (+1 front, -1 back). y: same for the short faces. zw: visible. */
    uFacing: { value: new THREE.Vector4(1, 1, 1, 1) },
  }
}
export type ShowUniforms = ReturnType<typeof createShowUniforms>

/** `?showtime=SECONDS` freezes the show, so captures of two builds match. */
const pinnedTime = (() => {
  if (typeof window === 'undefined') return null
  const raw = new URLSearchParams(window.location.search).get('showtime')
  const seconds = raw === null || raw === '' ? NaN : Number(raw)
  return Number.isFinite(seconds) ? Math.max(0, seconds) : null
})()

export function updateShow(uniforms: ShowUniforms, elapsed: number) {
  const time = pinnedTime ?? elapsed
  const slot = Math.floor(time / HOLD_SECONDS)
  const a = SCENES[slot % SCENES.length]!
  const b = SCENES[(slot + 1) % SCENES.length]!
  const mix = THREE.MathUtils.smoothstep(time % HOLD_SECONDS, HOLD_SECONDS - BLEND_SECONDS, HOLD_SECONDS)
  const lerp = (x: number, y: number) => x + (y - x) * mix

  uniforms.uTime.value = time
  uniforms.uSceneA.value = slot % SCENES.length
  uniforms.uSceneB.value = (slot + 1) % SCENES.length
  uniforms.uMix.value = mix
  uniforms.uWash.value.copy(a.wash).lerp(b.wash, mix)
  uniforms.uAccent.value.copy(a.accent).lerp(b.accent, mix)
  uniforms.uGlow.value = lerp(a.glow, b.glow)
  uniforms.uBeams.value.set(lerp(a.beams[0], b.beams[0]), lerp(a.beams[1], b.beams[1]), lerp(a.beams[2], b.beams[2]))
  uniforms.uFrame.value = lerp(a.frame, b.frame)
  uniforms.uEmbers.value = lerp(a.embers, b.embers)
  uniforms.uConfetti.value = lerp(a.confetti, b.confetti)
  uniforms.uRainbow.value = lerp(a.rainbow, b.rainbow)
  uniforms.uTitle.value = lerp(a.title, b.title)
  uniforms.uFigure.value = lerp(a.figure, b.figure)
  uniforms.uBeat.value = Math.exp(-(time % 1.6) * 2.6)
}

import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { QualitySettings, QualityTier } from './quality'
import { publishStats } from './liveStats'
import { buildLight, buildStage, type StageBudget } from './splats/buildStage'
import { LED, PERFORMER } from './splats/dimensions'
import { buildPerformer } from './splats/performer'
import { createShowUniforms, updateShow } from './splats/show'
import { SplatLayer } from './splats/SplatLayer'

/**
 * The shared stage kit and its performer as real-time 3D Gaussian splats,
 * generated in code: no meshes and no bitmap textures. Laid out on the same
 * footprint as SharedStage so the two can be compared from any seat.
 *
 * Three draw calls:
 *   1. stage      sorted back to front, alpha blended
 *   2. light      additive beams, haze, halos; needs no order
 *   3. performer  sorted, drawn over the haze so the backlight outlines the figure
 */
type Kit = {
  uniforms: ReturnType<typeof createShowUniforms>
  stage: SplatLayer
  light: SplatLayer
  performer: SplatLayer
  count: number
}

function buildKit(budget: StageBudget): Kit {
  const uniforms = createShowUniforms()
  const performer = new SplatLayer(buildPerformer(budget.performer), { uniforms, renderOrder: 12 })
  const light = new SplatLayer(buildLight(budget), { uniforms, renderOrder: 11, additive: true })
  const stage = new SplatLayer(buildStage(budget, budget.total - light.count - performer.count), { uniforms, renderOrder: 10 })
  return { uniforms, stage, light, performer, count: stage.count + light.count + performer.count }
}

/** Kept per tier so flipping between the two stages does not rebuild 100k splats. */
const kits = new Map<QualityTier, Kit>()
function kitFor(quality: QualitySettings) {
  let kit = kits.get(quality.tier)
  if (!kit) {
    kit = buildKit({
      total: quality.splats,
      performer: quality.performerSplats,
      beams: quality.splatBeams,
      haze: quality.splatHaze,
      imagScreens: quality.imagScreens,
    })
    kits.set(quality.tier, kit)
  }
  return kit
}

const PERFORMER_ORIGIN = [PERFORMER.x, PERFORMER.y, PERFORMER.z] as const

export function Stage3DGS({ quality }: { quality: QualitySettings }) {
  const kit = useMemo(() => kitFor(quality), [quality])
  const wash = useRef<THREE.PointLight>(null)

  useEffect(() => {
    publishStats({ splats: kit.count })
    return () => {
      publishStats({ splats: 0 })
      kit.stage.releaseGpu()
      kit.light.releaseGpu()
      kit.performer.releaseGpu()
    }
  }, [kit])

  useFrame(({ camera, clock }) => {
    const { uniforms, stage, performer } = kit
    updateShow(uniforms, clock.elapsedTime)

    const eye = camera.position
    const facing = uniforms.uFacing.value
    facing.set(
      eye.z >= 0 ? 1 : -1,
      eye.x >= 0 ? 1 : -1,
      Math.abs(eye.z) > LED.depth / 2 ? 1 : 0,
      Math.abs(eye.x) > LED.width / 2 ? 1 : 0,
    )
    stage.sort(eye, facing, quality.splatSortInterval)
    performer.sort(eye, facing, quality.splatSortInterval, PERFORMER_ORIGIN)

    if (wash.current) {
      wash.current.color.copy(uniforms.uWash.value)
      wash.current.intensity = 5000 * uniforms.uGlow.value * (1 + 0.25 * uniforms.uBeat.value)
    }
  })

  return (
    <group>
      <primitive object={kit.stage.mesh} />
      <primitive object={kit.light.mesh} />
      <primitive object={kit.performer.mesh} />
      {/* The splats emit; this carries their colour onto the stadium geometry. */}
      <pointLight ref={wash} position={[0, LED.bottom + LED.height / 2, 0]} decay={2} />
    </group>
  )
}

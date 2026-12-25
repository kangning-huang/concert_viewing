import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'

type Props = {
  msaa: number
  bloom?: { strength: number; radius: number; threshold: number }
}

const RESTRAINED = { strength: 0.34, radius: 0.55, threshold: 0.92 }

/** Bloom for LEDs and bulbs, restrained by default. Lazy-loaded; never mounted on Medium/Low. */
export default function PostFx({ msaa, bloom = RESTRAINED }: Props) {
  const gl = useThree((state) => state.gl)
  const scene = useThree((state) => state.scene)
  const camera = useThree((state) => state.camera)
  const size = useThree((state) => state.size)
  const dpr = useThree((state) => state.viewport.dpr)

  const composer = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: msaa })
    const next = new EffectComposer(gl, target)
    next.addPass(new RenderPass(scene, camera))
    next.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), bloom.strength, bloom.radius, bloom.threshold))
    next.addPass(new OutputPass())
    return next
  }, [gl, scene, camera, msaa, bloom])

  useEffect(() => {
    composer.setPixelRatio(dpr)
    composer.setSize(size.width, size.height)
  }, [composer, dpr, size])

  useEffect(() => () => composer.dispose(), [composer])

  // Priority > 0 takes over from R3F's default render.
  useFrame((_, delta) => composer.render(delta), 1)
  return null
}

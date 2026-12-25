import { useEffect, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

export const floor = 2.4
export type Mode = '全景' | '近颜' | '背面' | null
export type Status = 'loading' | 'ready' | 'error'

function Fox({ report }: { report: (status: Status) => void }) {
  const { camera, gl, scene } = useThree()
  useEffect(() => {
    let cancelled = false
    let release: (() => void) | undefined
    async function load() {
      const { SparkRenderer, SplatMesh } = await import('@sparkjsdev/spark')
      if (cancelled) return
      const fox = new SplatMesh({ url: import.meta.env.BASE_URL + 'performer/xue-fox.spz' })
      try {
        await fox.initialized
        if (cancelled) return
        const spark = new SparkRenderer({ renderer: gl })
        camera.add(spark)
        scene.add(camera)
        fox.position.y = floor
        scene.add(fox)
        release = () => {
          scene.remove(fox)
          camera.remove(spark)
          spark.dispose()
          fox.dispose()
        }
        report('ready')
      } finally {
        if (!release) fox.dispose()
      }
    }
    load().catch(() => { if (!cancelled) report('error') })
    return () => {
      cancelled = true
      release?.()
    }
  }, [camera, gl, scene, report])
  return null
}

export function Performer({ active, ready, enter, report }: {
  active: boolean; ready: boolean; enter: () => void; report: (status: Status) => void
}) {
  const [hover, setHover] = useState(false)
  const canvas = useThree(s => s.gl.domElement)
  const pool = useRef<THREE.MeshBasicMaterial>(null)
  useEffect(() => {
    if (hover && !active) canvas.style.cursor = 'pointer'
    return () => { canvas.style.cursor = '' }
  }, [hover, active, canvas])
  useFrame(({ clock }) => {
    if (pool.current) pool.current.opacity = hover && !active ? .55 + .25 * Math.sin(clock.elapsedTime * 6) : .18
  })
  return <group position={[0, floor, 0]}>
    {active && <Fox report={report} />}
    {!active && <mesh position={[0, 1, 0]} onPointerOver={() => setHover(true)}
      onPointerOut={() => setHover(false)} onClick={e => { if (e.delta < 6) { setHover(false); enter() } }}>
      <sphereGeometry args={[1.45, 12, 8]} />
      <meshBasicMaterial visible={false} />
    </mesh>}
    {!ready && <group>
      <mesh position={[0,.75,0]}><cylinderGeometry args={[.22,.35,1.48,12]} /><meshStandardMaterial color="#751634" /></mesh>
      <mesh position={[0,1.41,0]} scale={[1,.55,.7]}><sphereGeometry args={[.32]} /><meshBasicMaterial color="#be9479" /></mesh>
      <mesh position={[0,1.64,0]}><sphereGeometry args={[.145]} /><meshBasicMaterial color="#fff1db" /></mesh>
    </group>}
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,.004,0]}>
      <ringGeometry args={[1.39,1.405,128]} />
      <meshBasicMaterial ref={pool} color="#addfff" transparent depthWrite={false} />
    </mesh>
  </group>
}

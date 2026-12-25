import { useFrame, useThree } from '@react-three/fiber'
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { publishStats } from './liveStats'
import type { QualitySettings } from './quality'
import { scanPlacement, scanUrl, type ScanId } from './splatScans'
import { SplatSurround } from './SplatSurround'

const FADE_SECONDS = 0.7

/**
 * The stage as a real 3D Gaussian scan of the concert, drawn by Spark.
 *
 * The previous scan stays up until the next one has loaded, so changing scan or
 * quality tier never drops to an empty stadium.
 */
export default function Stage3DGS({ scan, quality }: { scan: ScanId; quality: QualitySettings }) {
  const gl = useThree((state) => state.gl)
  const root = useRef<THREE.Group>(null)
  const shown = useRef<SplatMesh | null>(null)
  const url = useMemo(() => scanUrl(scan, quality.splatDetail), [scan, quality.splatDetail])

  useEffect(() => {
    const group = root.current!
    // Full-float centres: at stadium distances half floats are as coarse as the splats are small.
    const spark = new SparkRenderer({ renderer: gl, accumExtSplats: true })
    group.add(spark)
    return () => {
      group.remove(spark)
      spark.dispose()
      if (shown.current) {
        group.remove(shown.current)
        shown.current.dispose()
        shown.current = null
      }
      publishStats({ splats: 0, loading: null })
    }
  }, [gl])

  useEffect(() => {
    const group = root.current!
    let cancelled = false
    publishStats({ loading: 0 })
    const mesh = new SplatMesh({
      url,
      extSplats: true,
      raycastable: false,
      editable: false,
      onProgress: ({ loaded, total }) => {
        if (!cancelled && total > 0) publishStats({ loading: Math.min(loaded / total, 1) })
      },
    })
    const { position, quaternion, scale } = scanPlacement(scan)
    mesh.position.copy(position)
    mesh.quaternion.copy(quaternion)
    mesh.scale.setScalar(scale)
    mesh.opacity = shown.current ? 1 : 0

    mesh.initialized.then(
      () => {
        if (cancelled) return mesh.dispose()
        if (shown.current) {
          group.remove(shown.current)
          shown.current.dispose()
        }
        shown.current = mesh
        group.add(mesh)
        publishStats({ splats: mesh.numSplats, loading: null })
      },
      (error: unknown) => {
        if (cancelled) return
        console.error('3DGS scan failed to load', url, error)
        publishStats({ loading: 'failed' })
      },
    )
    return () => {
      cancelled = true
    }
  }, [gl, scan, url])

  useFrame((_, delta) => {
    const mesh = shown.current
    if (mesh && mesh.opacity < 1) mesh.opacity = Math.min(1, mesh.opacity + Math.min(delta, 0.1) / FADE_SECONDS)
  })

  return (
    <>
      <SplatSurround scan={scan} />
      <group ref={root} />
    </>
  )
}

import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { SCANS, scanPlacement, surroundUrl, type ScanId } from './splatScans'

const RADIUS = 700

/**
 * Night air around the scan. A photo ends at its frame; this carries a heavy
 * blur of that same photo on outwards, darkening as it goes, so the scan melts
 * into the stadium and gaps that open while orbiting show matching colour, not
 * black. It is a backdrop and holds no detail that could pass for the photo.
 */
export function SplatSurround({ scan }: { scan: ScanId }) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uPhoto: { value: null as THREE.Texture | null },
          uExtent: { value: new THREE.Vector2(1, 1) },
          uReady: { value: 0 },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = position; // the mesh carries the scan's rotation, so this is the photographer's own frame
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uPhoto;
          uniform vec2 uExtent;
          uniform float uReady;
          varying vec3 vDir;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
          void main() {
            vec3 d = normalize(vDir);
            // Angles rather than tangents, so it stays finite all the way round.
            vec2 p = vec2(atan(d.x, d.z), asin(clamp(d.y, -1.0, 1.0))) / atan(uExtent);
            // Past the border, slide back toward the middle of that edge so no streaks form.
            vec2 over = max(abs(p) - 1.0, 0.0);
            vec2 uv = clamp(p, -1.0, 1.0) * (1.0 - 0.25 * smoothstep(0.0, 2.0, over));
            vec3 c = texture2D(uPhoto, uv * 0.5 + 0.5).rgb;
            c *= mix(1.0, 0.22, smoothstep(0.0, 2.2, length(over)));
            c *= mix(1.0, 0.3, smoothstep(0.0, 0.8, p.y - 1.0)); // +Y is down: the near field falls into shadow
            gl_FragColor = vec4(c * uReady, 1.0);
            #include <colorspace_fragment>
            gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0; // no banding on a dark gradient
          }`,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
      }),
    [],
  )
  useEffect(() => () => material.dispose(), [material])

  useEffect(() => {
    let cancelled = false
    let texture: THREE.Texture | null = null
    new THREE.TextureLoader().loadAsync(surroundUrl(scan)).then(
      (loaded) => {
        if (cancelled) return loaded.dispose()
        texture = loaded
        loaded.colorSpace = THREE.SRGBColorSpace
        loaded.flipY = false // photo row 0 is the top, and +Y is down in scan space
        const { x, y } = SCANS[scan].photo
        material.uniforms.uPhoto.value = loaded
        material.uniforms.uExtent.value.set(x, y)
        material.uniforms.uReady.value = 1
      },
      (error: unknown) => console.error('3DGS surround failed to load', error),
    )
    return () => {
      cancelled = true
      material.uniforms.uReady.value = 0
      texture?.dispose()
    }
  }, [material, scan])

  const { position, quaternion } = useMemo(() => scanPlacement(scan), [scan])
  return (
    <mesh position={position} quaternion={quaternion} renderOrder={-2} material={material} frustumCulled={false}>
      <sphereGeometry args={[RADIUS, 48, 32]} />
    </mesh>
  )
}

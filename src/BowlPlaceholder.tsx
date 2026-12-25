import { useEffect, useMemo } from 'react'
import type { VenueId } from './App'
import type { QualitySettings } from './quality'
import * as THREE from 'three'
import { standsTexture, seededRandom, crowdGlowTexture } from './stageTextures'

const INNER = 22
const OUTER = 90
/** Keep the sparkle off the area immediately around the stage. */
const CROWD_START = 31

/** Decorative audience backdrop only. Camera elevations are illustrative. */
function Audience() {
  const stands = useMemo(standsTexture, [])
  useEffect(() => () => stands.dispose(), [stands])
  const [positions, colors] = useMemo(() => {
    const rand = seededRandom(531)
    const xyz = [], rgb = []
    const palette = [0x9a50ff,0xe599ff,0x729aff,0xffb1dc,0xffead2].map(c=>new THREE.Color(c))
    for(let i=0;i<56000;i++) {
      const a=rand()*Math.PI*2
      const elevated=i%2===0
      const y=elevated ? rand()*34 : rand()*1.7
      const r=elevated ? 85+y*.68 : 32+rand()*52
      if(elevated && y%11.33>10) continue
      xyz.push(r*Math.cos(a),y,r*Math.sin(a))
      const c=palette[Math.floor(rand()**1.8*5)]
      const power=.12+rand()**5*3
      rgb.push(c.r*power,c.g*power,c.b*power)
    }
    return [new Float32Array(xyz), new Float32Array(rgb)]
  }, [])
  return <>
    <mesh position={[0,17,0]}>
      <cylinderGeometry args={[109,86,34,128,1,true]} />
      <meshBasicMaterial map={stands} side={THREE.BackSide} toneMapped={false} />
    </mesh>
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions,3]} />
        <bufferAttribute attach="attributes-color" args={[colors,3]} />
      </bufferGeometry>
      <pointsMaterial vertexColors size={.21} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  </>
}

export function BowlPlaceholder({ venue, quality }: { venue: VenueId; quality: QualitySettings }) {
  const color = venue === 'nest' ? '#1e2433' : '#182028'
  const crowd = useMemo(() => crowdGlowTexture(quality.crowdTexture, CROWD_START / OUTER), [quality.crowdTexture])
  useEffect(() => () => crowd.dispose(), [crowd])
  return (
    <group>
      <Audience />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <ringGeometry args={[INNER, OUTER, 64]} />
        <meshStandardMaterial color={color} roughness={1} metalness={0} envMapIntensity={0} emissive="#ffffff" emissiveMap={crowd} emissiveIntensity={quality.crowdTexture >= 1024 ? 0.9 : 0.55} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} receiveShadow>
        <circleGeometry args={[INNER, 64]} />
        <meshStandardMaterial color="#0c1018" roughness={1} />
      </mesh>
    </group>
  )
}

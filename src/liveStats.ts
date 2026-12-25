import { useSyncExternalStore } from 'react'

/**
 * Live readout for the HUD. Kept outside React state so a new FPS sample
 * re-renders two numbers, not the 3D scene.
 */
export type LiveStats = { fps: number; splats: number }

let stats: LiveStats = { fps: 0, splats: 0 }
const listeners = new Set<() => void>()

export function publishStats(patch: Partial<LiveStats>) {
  const next = { ...stats, ...patch }
  if (next.fps === stats.fps && next.splats === stats.splats) return
  stats = next
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useLiveStats() {
  return useSyncExternalStore(subscribe, () => stats)
}

import type { ReactNode } from 'react'
import type { SeatPreset, StageMode, VenueId } from './App'
import { useLiveStats } from './liveStats'
import type { QualityTier } from './quality'

type Props = {
  venue: VenueId
  seat: SeatPreset
  tier: QualityTier
  stage: StageMode
  onStage: (s: StageMode) => void
  onVenue: (v: VenueId) => void
  onSeat: (s: SeatPreset) => void
  onTier: (t: QualityTier) => void
  onBackMap?: () => void
}

const STAGES: { id: StageMode; label: string }[] = [
  { id: '3dgs', label: '3DGS 舞台' },
  { id: 'classic', label: '原版舞台' },
]

export function Hud({ venue, seat, tier, stage, onStage, onVenue, onSeat, onTier, onBackMap }: Props) {
  return (
    <>
      <div className="hud-top">
        <div className="hud-build">
          <span className="hud-badge">Opus 5.6</span>
          <LiveReadout />
        </div>
        <div className="stage-toggle" role="group" aria-label="舞台版本">
          {STAGES.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={stage === id} className={stage === id ? 'on' : undefined} onClick={() => onStage(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="hud">
        <div className="hud-meta">
          {venue === 'wuxi' ? '无锡奥体 · 万兽之王' : '鸟巢 · 效果演示'} · {seat} · {tier}
        </div>
        <div className="hud-chips">
          {onBackMap ? (
            <Chip active={false} ghost onClick={onBackMap}>
              选座图
            </Chip>
          ) : null}
          <Chip active={venue === 'wuxi'} onClick={() => onVenue('wuxi')}>
            无锡交付
          </Chip>
          <Chip active={venue === 'nest'} onClick={() => onVenue('nest')}>
            鸟巢演示
          </Chip>
          <Chip active={seat === '贴脸'} onClick={() => onSeat('贴脸')}>
            贴脸
          </Chip>
          <Chip active={seat === '黄金角'} onClick={() => onSeat('黄金角')}>
            黄金角
          </Chip>
          <Chip active={seat === 'overview'} onClick={() => onSeat('overview')}>
            全场
          </Chip>
          {(['ultra', 'high', 'medium', 'low'] as QualityTier[]).map((t) => (
            <Chip key={t} active={tier === t} onClick={() => onTier(t)}>
              {t}
            </Chip>
          ))}
        </div>
      </div>
    </>
  )
}

/** Splats submitted per frame and the frame rate. Subscribes on its own so the rest of the HUD stays still. */
function LiveReadout() {
  const { fps, splats } = useLiveStats()
  return (
    <span className="hud-stats">
      {splats > 0 ? <span>{Math.round(splats / 1000)}k splats</span> : null}
      <span>{fps > 0 ? `${fps} FPS` : '– FPS'}</span>
    </span>
  )
}

function Chip({
  active,
  onClick,
  children,
  ghost,
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
  ghost?: boolean
}) {
  const cls = ['chip', active ? 'on' : '', ghost ? 'ghost' : ''].filter(Boolean).join(' ')
  return (
    <button type="button" className={cls} onClick={onClick}>
      {children}
    </button>
  )
}

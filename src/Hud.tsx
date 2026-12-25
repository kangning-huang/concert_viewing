import type { ReactNode } from 'react'
import type { SeatPreset, StageMode, VenueId } from './App'
import { useLiveStats } from './liveStats'
import type { QualityTier } from './quality'
import { SCANS, type ScanId } from './splatScans'

type Props = {
  venue: VenueId
  seat: SeatPreset
  tier: QualityTier
  stage: StageMode
  scan: ScanId
  onStage: (s: StageMode) => void
  onScan: (s: ScanId) => void
  onVenue: (v: VenueId) => void
  onSeat: (s: SeatPreset) => void
  onTier: (t: QualityTier) => void
  onBackMap?: () => void
}

const STAGES: { id: StageMode; label: string }[] = [
  { id: '3dgs', label: '3DGS 实景' },
  { id: 'classic', label: '原版舞台' },
]

const SCAN_OPTIONS = (Object.keys(SCANS) as ScanId[]).map((id) => ({ id, label: SCANS[id].label }))

export function Hud({ venue, seat, tier, stage, scan, onStage, onScan, onVenue, onSeat, onTier, onBackMap }: Props) {
  return (
    <>
      <div className="hud-top">
        <div className="hud-build">
          <span className="hud-badge">{stage === '3dgs' ? 'Opus 5.6 · Apple SHARP 3DGS' : 'Opus 5.6'}</span>
          <LiveReadout />
        </div>
        <div className="hud-switches">
          <Segmented label="舞台版本" options={STAGES} value={stage} onPick={onStage} />
          {stage === '3dgs' ? <Segmented label="实景扫描" options={SCAN_OPTIONS} value={scan} onPick={onScan} /> : null}
        </div>
      </div>
      {stage === '3dgs' ? <LoadingNote /> : null}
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

function Segmented<T extends string>({
  label,
  options,
  value,
  onPick,
}: {
  label: string
  options: { id: T; label: string }[]
  value: T
  onPick: (id: T) => void
}) {
  return (
    <div className="stage-toggle" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          className={value === option.id ? 'on' : undefined}
          onClick={() => onPick(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function LoadingNote() {
  const { loading } = useLiveStats()
  if (loading === null) return null
  if (loading === 'failed') {
    return (
      <div className="scan-loading" role="alert">
        实景加载失败，请刷新重试，或切换到原版舞台
      </div>
    )
  }
  const percent = Math.round(loading * 100)
  return (
    <div className="scan-loading" role="progressbar" aria-label="实景加载进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      实景加载中 {percent}%
      <i style={{ transform: `scaleX(${loading})` }} />
    </div>
  )
}

/** Splats in the loaded scan and the frame rate. Subscribes on its own so the rest of the HUD stays still. */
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

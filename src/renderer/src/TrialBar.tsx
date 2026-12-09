import { useEffect, useRef, useState } from 'react'
import { TRIAL_LABELS, trialDuration, type TrialRun, type TrialsView } from '@shared/trials'
import { formatDuration } from './format'
import { floorsOf } from './TrialsTab'

/** The height the bar is drawn for; the window's real height scales everything from this. */
const DESIGN_HEIGHT = 87

/** A made-up run in progress, shown while the player is placing the bar outside a run. */
const DEMO: TrialRun = {
  id: 0,
  kind: 'sekhemas',
  startedAt: 0,
  endedAt: null,
  outcome: 'active',
  level: 75,
  rooms: [
    ...[6, 48, 52, 39, 61, 44, 58, 35, 97].map((seconds, i) => ({ areaId: 'Sanctum_1', floor: 1, entrance: i === 0, ms: seconds * 1000 })),
    ...[5, 55, 43, 62, 21].map((seconds, i) => ({ areaId: 'Sanctum_2', floor: 2, entrance: i === 0, ms: seconds * 1000 }))
  ],
  transitMs: 0,
  deaths: 0,
  outcomeSetByPlayer: false
}

/** The horizontal tracker of a trial run: its rooms with their times, the run's clock, the session's count. */
export function TrialBar({ view, now, demo }: { view: TrialsView; now: number; demo: boolean }) {
  const wrap = useRef<HTMLDivElement | null>(null)
  const [zoom, setZoom] = useState(1)

  // Everything is drawn for one height; a taller or shorter window scales it as a whole.
  useEffect(() => {
    const element = wrap.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      setZoom(Math.min(3, Math.max(0.5, element.clientHeight / DESIGN_HEIGHT)))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const run = view.active?.run ?? (demo ? DEMO : null)
  const room = view.active ? view.active.room : demo ? DEMO.rooms.length - 1 : null
  const live = view.active && view.active.room !== null ? Math.max(0, now - view.active.since) : 0
  const stats = run ? view.stats[run.kind].session : null

  return (
    <div className="sbar-wrap" ref={wrap}>
      {run && (
        <div className="sbar" style={{ zoom }}>
          <div className="side left">
            <div className="big">{formatDuration(trialDuration(run) + live)}</div>
            <div className="cap">{TRIAL_LABELS[run.kind]}</div>
          </div>
          <div className="main">
            <div className="floors">
              {floorsOf(run).map((floor) => {
                const current = floor.rooms.some((entry) => entry.index === room)
                const rooms = floor.rooms.filter((entry) => !entry.entrance)
                return (
                  <div key={floor.floor} className={`floor ${current ? 'now' : 'done'}`}>
                    <div className="rooms">
                      {rooms.map((entry) => (
                        <div key={entry.index} className={`room ${entry.index === room ? 'now' : 'done'}`}>
                          <span className="t">{formatDuration(entry.ms + (entry.index === room ? live : 0))}</span>
                          <i />
                        </div>
                      ))}
                    </div>
                    <div className="foot">
                      <b>{run.kind === 'chaos' ? `Раунд ${rooms.length}` : `Этаж ${floor.floor}`}</b>
                      <span className="ft">
                        {formatDuration(floor.rooms.reduce((sum, entry) => sum + entry.ms, 0) + (current ? live : 0))}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
          <div className="side right">
            <div className="big small">{run.level != null ? `ур. ${run.level}` : '—'}</div>
            <div className="cap">зона</div>
            <div className="counts" title="Забегов этого испытания за сессию">
              <span>
                за сессию <b>{(stats?.runs ?? 0) + (view.active ? 1 : 0)}</b>
              </span>
              <span>
                пройдено <b>{stats?.completed ?? 0}</b>
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

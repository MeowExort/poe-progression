import { useState } from 'react'
import { TRIAL_KINDS, TRIAL_LABELS, trialDuration, type TrialKind, type TrialRun, type TrialTotals, type TrialsView } from '@shared/trials'
import { formatDateTime, formatDuration } from './format'
import { useNow } from './hooks'

const time = (ms: number | null): string => (ms == null ? '—' : formatDuration(ms))

/** Rooms of a run by floor, in order; the Trial of Chaos has the one "floor". */
export function floorsOf(run: TrialRun): { floor: number; rooms: { ms: number; entrance: boolean; index: number }[] }[] {
  const floors: { floor: number; rooms: { ms: number; entrance: boolean; index: number }[] }[] = []
  run.rooms.forEach((room, index) => {
    let floor = floors.find((entry) => entry.floor === room.floor)
    if (!floor) floors.push((floor = { floor: room.floor, rooms: [] }))
    floor.rooms.push({ ms: room.ms, entrance: room.entrance, index })
  })
  return floors
}

/** "3 этажа · 21 комната" or "7 раундов". */
export function sizeText(run: TrialRun): string {
  const rooms = run.rooms.filter((room) => !room.entrance).length
  if (run.kind === 'chaos') return `раундов: ${rooms}`
  return `этажей: ${new Set(run.rooms.map((room) => room.floor)).size} · комнат: ${rooms}`
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stat-tile">
      <dt>{label}</dt>
      <dd>{value}</dd>
      {note && <small>{note}</small>}
    </div>
  )
}

function Totals({ totals, kind }: { totals: TrialTotals; kind: TrialKind }) {
  return (
    <dl className="stat-grid">
      <Tile label="Забегов" value={String(totals.runs)} note={`пройдено ${totals.completed} · провалено ${totals.failed}`} />
      <Tile label="Средний пройденный" value={time(totals.avgRunMs)} />
      <Tile label={kind === 'chaos' ? 'Средний раунд' : 'Средняя комната'} value={time(totals.avgRoomMs)} />
      <Tile label="Самый быстрый" value={time(totals.fastest?.durationMs ?? null)} note={totals.fastest ? formatDateTime(totals.fastest.startedAt) : undefined} />
      <Tile label="Всего в испытании" value={time(totals.runs ? totals.totalMs : null)} />
    </dl>
  )
}

function RoomTimes({ run, liveRoom, live }: { run: TrialRun; liveRoom?: number | null; live?: number }) {
  return (
    <ul className="floor-times">
      {floorsOf(run).map((floor) => (
        <li key={floor.floor}>
          <span className="muted">{run.kind === 'chaos' ? 'Раунды' : `Этаж ${floor.floor}`}</span>
          <strong>{formatDuration(floor.rooms.reduce((sum, room) => sum + room.ms + (room.index === liveRoom ? (live ?? 0) : 0), 0))}</strong>
          <small className="muted">
            {floor.rooms
              .filter((room) => !room.entrance)
              .map((room) => formatDuration(room.ms + (room.index === liveRoom ? (live ?? 0) : 0)))
              .join(' · ')}
          </small>
        </li>
      ))}
    </ul>
  )
}

function Active({ view }: { view: TrialsView }) {
  const now = useNow()
  const active = view.active
  if (!active) return null
  const live = active.room !== null ? Math.max(0, now - active.since) : 0
  return (
    <section>
      <h4>
        Идёт забег: {TRIAL_LABELS[active.run.kind]} · {formatDuration(trialDuration(active.run) + live)}
      </h4>
      <p className="muted">
        {sizeText(active.run)}
        {active.run.level != null ? ` · уровень зоны ${active.run.level}` : ''}
        {active.run.deaths ? ` · смертей: ${active.run.deaths}` : ''}
      </p>
      <RoomTimes run={active.run} liveRoom={active.room} live={live} />
      <div className="actions">
        <button onClick={() => void window.poe.trials.endActive('completed')}>Забег пройден</button>
        <button onClick={() => void window.poe.trials.endActive('failed')}>Забег провален</button>
      </div>
    </section>
  )
}

function Run({ run }: { run: TrialRun }) {
  const won = run.outcome === 'completed'
  const [confirming, setConfirming] = useState(false)
  return (
    <details className="method run">
      <summary>
        <span className="muted">{formatDateTime(run.startedAt)}</span>
        <span className={won ? 'ok' : 'bad'}>{won ? 'пройден' : 'провален'}</span>
        <span>{formatDuration(trialDuration(run))}</span>
        <span className="muted">{sizeText(run)}</span>
        {run.level != null && <span className="muted">ур. {run.level}</span>}
      </summary>
      <RoomTimes run={run} />
      <p className="muted">
        {run.deaths ? `Смертей: ${run.deaths}. ` : ''}
        {run.transitMs > 0 ? `Между этажами: ${formatDuration(run.transitMs)}. ` : ''}
        Зоны по логу: {[...new Set(run.rooms.map((room) => room.areaId))].join(', ')}
      </p>
      <div className="actions">
        <button onClick={() => void window.poe.trials.setOutcome(run.id, won ? 'failed' : 'completed')}>
          {won ? 'На самом деле провален' : 'На самом деле пройден'}
        </button>
        {confirming ? (
          <span className="confirm">
            <span className="bad">Удалить забег навсегда? Он пропадёт из истории и всей статистики.</span>
            <button className="danger" onClick={() => void window.poe.trials.deleteRun(run.id)}>
              Да, удалить
            </button>
            <button onClick={() => setConfirming(false)}>Отмена</button>
          </span>
        ) : (
          <button className="quiet" onClick={() => setConfirming(true)}>
            Удалить забег
          </button>
        )}
      </div>
    </details>
  )
}

/** Runs of the Trial of the Sekhemas and the Trial of Chaos: the one in progress, statistics, history. */
export function TrialsTab({ view }: { view: TrialsView }) {
  const [kind, setKind] = useState<TrialKind>(view.active?.run.kind ?? 'sekhemas')
  const [scope, setScope] = useState<'session' | 'allTime'>('session')
  const runs = view.runs.filter((run) => run.kind === kind)

  return (
    <div className="plan">
      <aside className="plan-side">
        <section className="side-block">
          <h4>Как это работает</h4>
          <p className="hint">
            Забеги распознаются сами по логу игры: приложение считает время каждой комнаты (в Испытании Хаосом — каждого
            раунда), этажа и забега и ведёт статистику. На время забега поверх игры появляется полоска.
          </p>
          <p className="hint">
            Победу и поражение лог не записывает. Забег, в котором персонаж погиб, считается проваленным, остальные —
            пройденными. Если честь кончилась без смерти или ты вышел сам — поправь исход кнопкой у забега.
          </p>
          <p className="hint">Лут в испытаниях пока не считается.</p>
        </section>
        <div className="actions">
          <button onClick={() => void window.poe.trials.newSession()}>Новая сессия</button>
        </div>
        <small>Статистика «за сессию» считается с {formatDateTime(view.sessionStartedAt)}.</small>
      </aside>

      <div className="plan-main pob-view">
        <Active view={view} />
        <nav className="acts">
          {TRIAL_KINDS.map((entry) => (
            <button key={entry} className={entry === kind ? 'active' : ''} onClick={() => setKind(entry)}>
              {TRIAL_LABELS[entry]}
              {view.active?.run.kind === entry && <i className="dot" />}
            </button>
          ))}
        </nav>
        <section>
          <div className="list-head">
            <h4>Статистика</h4>
            <nav className="acts">
              <button className={scope === 'session' ? 'active' : ''} onClick={() => setScope('session')}>
                За сессию
              </button>
              <button className={scope === 'allTime' ? 'active' : ''} onClick={() => setScope('allTime')}>
                За всё время
              </button>
            </nav>
          </div>
          <Totals totals={view.stats[kind][scope]} kind={kind} />
        </section>
        <section>
          <h4>Забеги</h4>
          {runs.map((run) => (
            <Run key={run.id} run={run} />
          ))}
          {runs.length === 0 && <p className="empty">Забегов пока нет: зайди в {TRIAL_LABELS[kind]} — он появится здесь сам.</p>}
        </section>
      </div>
    </div>
  )
}

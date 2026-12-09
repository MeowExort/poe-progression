import { useState } from 'react'
import { GAME_LABELS } from '@shared/api'
import { Feed } from './Feed'
import { FilterTab } from './FilterTab'
import { formatDuration } from './format'
import { useFilter, useNow, usePlan, usePoe2Plan, useSanctum, useSession, useTrials, useUpdate } from './hooks'
import { PlanTab } from './PlanTab'
import { Poe2PlanTab } from './Poe2PlanTab'
import { SanctumTab } from './SanctumTab'
import { Settings } from './Settings'
import { TrialsTab } from './TrialsTab'
import { UpdateBanner } from './UpdateBanner'

type Tab = 'plan' | 'filter' | 'sanctum' | 'trials' | 'feed' | 'unknown' | 'settings'

export function Dashboard() {
  const session = useSession()
  const now = useNow()
  const plan = usePlan()
  const poe2Plan = usePoe2Plan()
  const sanctum = useSanctum()
  const update = useUpdate()
  const filter = useFilter()
  const trials = useTrials()
  const [picked, setTab] = useState<Tab>('plan')
  if (!session || !plan || !poe2Plan || !sanctum || !update || !filter || !trials) return null

  const { area, character, log } = session
  const poe2 = session.game === 'poe2'
  // The Sanctum tab goes away with the game it belongs to, and so does the trials tab.
  const tab: Tab = (poe2 && picked === 'sanctum') || (!poe2 && picked === 'trials') ? 'plan' : picked
  const tabs: { id: Tab; label: string }[] = [
    { id: 'plan', label: 'План' },
    { id: 'filter', label: 'Фильтр' },
    // Each game has its own runs to track: the Sanctum in one, the trials in the other.
    poe2 ? { id: 'trials', label: `Испытания${trials.active ? ' ●' : ''}` } : { id: 'sanctum', label: 'Sanctum' },
    { id: 'feed', label: 'Лента' },
    { id: 'unknown', label: `Нераспознанное${session.unknown.length ? ` · ${session.unknown.length}` : ''}` },
    { id: 'settings', label: 'Настройки' }
  ]

  return (
    <div className="app">
      <header className="topbar">
        <h1>PoE Progression</h1>
        <span className="pill" title="Игра определяется по пути к Client.txt; выбрать вручную можно в настройках.">
          {GAME_LABELS[session.game]}
        </span>
        <span className={`pill ${log.found ? 'ok' : 'bad'}`}>
          {log.found ? 'Лог подключён' : log.path ? 'Client.txt не найден' : 'Путь к логу не задан'}
        </span>
        <button onClick={() => void window.poe.toggleOverlay()}>
          {session.overlay.visible ? 'Скрыть оверлей' : 'Показать оверлей'}
          <kbd>{session.hotkey.accelerator}</kbd>
        </button>
      </header>

      <UpdateBanner update={update} inRun={poe2 ? trials.active !== null : sanctum.active !== null} />

      <section className="cards">
        <article className="card">
          <h2>Персонаж</h2>
          {character ? (
            <>
              <p className="value">{character.name}</p>
              <p className="sub">
                {character.level} ур. · {character.class}
              </p>
            </>
          ) : (
            <>
              <p className="value muted">—</p>
              <p className="sub">Определится при первом левел-апе.</p>
            </>
          )}
        </article>

        <article className="card">
          <h2>Зона</h2>
          {area ? (
            <>
              <p className="value">{area.name}</p>
              <p className="sub">
                {area.level != null ? `ур. ${area.level} · ` : ''}
                {formatDuration(now - area.enteredAt)}
                {area.areaId ? ` · ${area.areaId}` : ''}
              </p>
            </>
          ) : (
            <>
              <p className="value muted">—</p>
              <p className="sub">Определится при входе в любую зону.</p>
            </>
          )}
        </article>

        <article className="card">
          <h2>Сессия</h2>
          <p className="value">{formatDuration(now - session.startedAt)}</p>
          <p className="sub">
            Зон: {session.areasEntered} · Смертей: {session.deaths}
            {session.afk ? ' · AFK' : ''}
          </p>
        </article>
      </section>

      <nav className="tabs">
        {tabs.map((t) => (
          <button key={t.id} className={t.id === tab ? 'active' : ''} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>

      <main className="panel">
        {tab === 'plan' && (poe2 ? <Poe2PlanTab plan={poe2Plan} /> : <PlanTab plan={plan} />)}
        {tab === 'filter' && <FilterTab view={filter} />}
        {tab === 'sanctum' && !poe2 && <SanctumTab view={sanctum} session={session} />}
        {tab === 'trials' && poe2 && <TrialsTab view={trials} />}
        {tab === 'feed' && (
          <Feed entries={session.feed} empty="Событий пока нет. Зайди в игру и перейди в любую зону." />
        )}
        {tab === 'unknown' && (
          <>
            <p className="hint">
              Системные сообщения игры, которые парсер пока не понимает. Чат и шёпоты сюда не попадают.
            </p>
            <Feed entries={session.unknown} empty="Пусто." />
          </>
        )}
        {tab === 'settings' && <Settings session={session} update={update} />}
      </main>
    </div>
  )
}

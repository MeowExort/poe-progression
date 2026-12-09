import { currentGroup } from '@core/route/groups'
import type { SessionState } from '@shared/api'
import type { PlanView } from '@shared/plan'
import type { Poe2PlanView } from '@shared/poe2'
import { Feed } from './Feed'
import { GemLine } from './GemCheck'
import { formatDuration } from './format'
import { useNow, usePlan, usePoe2Plan, useSanctum, useSession, useTrials } from './hooks'
import { OverlayEdit } from './OverlayEdit'
import { SanctumBar } from './SanctumBar'
import { StepLine } from './StepLine'
import { TrialBar } from './TrialBar'
import { TreeLine, VendorSearches } from './TreeAdvice'

function PlanSteps({ plan, session }: { plan: PlanView; session: SessionState }) {
  const { steps, position } = plan
  const group = currentGroup(steps, position)
  const expected = steps[position]
  const actual = session.area
  // The log says we are somewhere the plan does not expect: tell the player how to resync.
  // A trip to town is routine (selling, stash), so it is not worth a warning.
  const offRoute =
    expected && actual?.areaId && actual.areaId !== expected.areaId && !actual.areaId.endsWith('_town')

  return (
    <section className="overlay-plan">
      <div className="overlay-nav">
        <button onClick={() => void window.poe.plan.moveGroup(-1)} title="Назад">
          ‹
        </button>
        <span>
          {expected ? `Акт ${expected.act} · шаг ${position + 1} из ${steps.length}` : 'Кампания пройдена'}
        </span>
        <button onClick={() => void window.poe.plan.moveGroup(1)} title="Вперёд">
          ›
        </button>
      </div>
      {offRoute && (
        <p className="off-route">
          План ждёт тебя в {expected.areaName}. Стрелками ‹ › можно подвинуть шаг.
        </p>
      )}
      <ol className="steps">
        {group.map((step) => (
          <li key={step.index} className="step">
            <StepLine step={step} />
          </li>
        ))}
      </ol>
      <GemLine plan={plan} />
      <TreeLine plan={plan} />
      {/* Vendors are in towns: that is where the search strings are of use. */}
      {actual?.areaId?.endsWith('_town') && <VendorSearches searches={plan.vendorSearches} compact />}
    </section>
  )
}

function Poe2Steps({ plan }: { plan: Poe2PlanView }) {
  const { steps, position } = plan
  const group = currentGroup(steps, position)
  const expected = steps[position]
  const label = expected ? (plan.acts.find((act) => act.act === expected.act)?.label ?? `Акт ${expected.act}`) : ''

  return (
    <section className="overlay-plan">
      <div className="overlay-nav">
        <button onClick={() => void window.poe.poe2.moveGroup(-1)} title="Назад">
          ‹
        </button>
        <span>{expected ? `${label} · шаг ${position + 1} из ${steps.length}` : 'Кампания пройдена'}</span>
        <button onClick={() => void window.poe.poe2.moveGroup(1)} title="Вперёд">
          ›
        </button>
      </div>
      {plan.awaitedIn && <p className="off-route">План ждёт тебя в {plan.awaitedIn}. Стрелками ‹ › можно подвинуть шаг.</p>}
      {expected && <h4 className="step-area">{expected.areaName}</h4>}
      <ol className="steps">
        {group.map((step) => (
          <li key={step.index} className="step">
            <StepLine step={step} />
          </li>
        ))}
      </ol>
    </section>
  )
}

export function Overlay() {
  const session = useSession()
  const plan = usePlan()
  const poe2Plan = usePoe2Plan()
  const sanctum = useSanctum()
  const trials = useTrials()
  const now = useNow()
  if (!session || !plan || !poe2Plan || !sanctum || !trials) return null

  const { area, character, log } = session
  const { layout, editing, bounds } = session.overlay

  // During a Sanctum or trial run the horizontal bar takes the side panel's place.
  if (layout === 'bar') {
    return (
      <div className="overlay-root">
        {session.game === 'poe2' ? <TrialBar view={trials} now={now} demo={editing} /> : <SanctumBar view={sanctum} now={now} demo={editing} />}
        {editing && <OverlayEdit layout="bar" bounds={bounds} />}
      </div>
    )
  }

  return (
    <div className="overlay-root">
      <div className="overlay">
        <header className="overlay-head">
          <div className="overlay-area">
            <strong>{area?.name ?? 'Зона неизвестна'}</strong>
            {area?.level != null && <span className="badge">ур. {area.level}</span>}
          </div>
          <span className="overlay-timer">{area ? formatDuration(now - area.enteredAt) : '—'}</span>
        </header>

        <dl className="overlay-stats">
          <div>
            <dt>Персонаж</dt>
            <dd>{character ? `${character.level} ур. · ${character.class}` : '—'}</dd>
          </div>
          <div>
            <dt>Смертей</dt>
            <dd>{session.deaths}</dd>
          </div>
          <div>
            <dt>Сессия</dt>
            <dd>{formatDuration(now - session.startedAt)}</dd>
          </div>
        </dl>

        {!log.found && <p className="warning">Client.txt не найден — укажи путь в настройках.</p>}

        {session.game === 'poe2' ? (
          <Poe2Steps plan={poe2Plan} />
        ) : plan.steps.length > 0 ? (
          <PlanSteps plan={plan} session={session} />
        ) : (
          <>
            <p className="off-route">Плана пока нет: пройди опросник и выбери билд в главном окне.</p>
            <Feed
              entries={session.feed.filter((entry) => entry.type !== 'dialogue')}
              limit={5}
              empty="Событий пока нет."
            />
          </>
        )}

        <footer className="overlay-foot">{session.hotkey.accelerator} — скрыть</footer>
      </div>
      {editing && <OverlayEdit layout="panel" bounds={bounds} />}
    </div>
  )
}

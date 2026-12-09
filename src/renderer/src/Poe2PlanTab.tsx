import { useState } from 'react'
import type { Poe2Build, Poe2PlanView } from '@shared/poe2'
import { PobImport } from './PobImport'
import { StepList } from './RouteView'

type View = 'route' | 'skills' | 'items' | 'notes'

const VIEW_LABELS: Record<View, string> = { route: 'Маршрут', skills: 'Скиллы', items: 'Предметы', notes: 'Заметки' }

function BuildBlock({ build }: { build: Poe2Build | null }) {
  const [replacing, setReplacing] = useState(false)
  const importCode = (code: string): Promise<string | null> => window.poe.poe2.importPob(code)

  if (!build || replacing) {
    return (
      <section className="side-block">
        <h4>Path of Building (PoE 2)</h4>
        {!build && (
          <p className="hint">
            Маршрут работает и без билда. Импортируй билд, чтобы рядом были его скиллы и предметы, а лут-фильтр знал,
            какое оружие и какую броню подсвечивать.
          </p>
        )}
        <PobImport importCode={importCode} onImported={() => setReplacing(false)} onCancel={build ? () => setReplacing(false) : undefined} />
      </section>
    )
  }

  return (
    <section className="side-block">
      <h4>Path of Building (PoE 2)</h4>
      <p>
        {build.className ?? 'Класс неизвестен'}
        {build.ascendancy ? ` · ${build.ascendancy}` : ''}
        {build.level ? ` · ур. ${build.level}` : ''}
      </p>
      <p className="muted">
        Наборов скиллов: {build.skillSets.length} · наборов предметов: {build.itemSets.length} · пассивок: {build.passives}
      </p>
      <div className="actions">
        <button onClick={() => setReplacing(true)}>Заменить</button>
        <button onClick={() => void window.poe.poe2.clearPob()}>Убрать</button>
      </div>
    </section>
  )
}

function SkillsView({ build }: { build: Poe2Build }) {
  if (!build.skillSets.length) return <p className="empty">В билде нет скиллов.</p>
  return (
    <div className="pob-view">
      <p className="hint">
        Скиллы билда с саппортами. Гемы в Path of Exile 2 делаются из неогранённых (Uncut Skill, Spirit и Support Gem):
        где их дают по маршруту, видно по голубым меткам у шагов.
      </p>
      {build.skillSets.map((set, index) => (
        <section key={index} className="gem-set">
          <span className="gem-set-title">{set.title}</span>
          {set.groups.map((group, g) => (
            <div key={g} className="gem-group">
              <h4>
                {group.label}
                {group.slot && <small> · {group.slot}</small>}
              </h4>
              <ul>
                {group.gems.map((gem, i) => (
                  <li key={i}>
                    <span className={`gem g-${gem.attribute}`}>{gem.name}</span>
                    {!gem.support && <small> — ур. {gem.level}</small>}
                    {!gem.id && <small className="bad"> — нет в моих данных об игре</small>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}

function ItemsView({ build }: { build: Poe2Build }) {
  if (!build.itemSets.length) return <p className="empty">В билде нет предметов.</p>
  return (
    <div className="pob-view">
      {build.itemSets.map((set, i) => (
        <details key={i} className="method" open={build.itemSets.length === 1}>
          <summary>{set.title}</summary>
          <table className="items">
            <tbody>
              {set.items.map((item, n) => (
                <tr key={n} title={item.mods.map((mod) => mod.text).join('\n')}>
                  <td className="muted">{item.slot}</td>
                  <td className={item.rarity === 'UNIQUE' ? 'unique' : ''}>{item.name}</td>
                  <td className="muted">{item.base ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}
      <p className="hint">Наведи на предмет, чтобы увидеть его моды.</p>
    </div>
  )
}

/** The Path of Exile 2 plan: the campaign route, and the imported build beside it. */
export function Poe2PlanTab({ plan }: { plan: Poe2PlanView }) {
  const [view, setView] = useState<View>('route')
  const { build } = plan
  const total = plan.steps.length
  const views: View[] = build ? ['route', 'skills', 'items', 'notes'] : ['route']
  const shown = views.includes(view) ? view : 'route'
  const labels = new Map(plan.acts.map((act) => [act.act, act.label]))

  return (
    <div className="plan">
      <aside className="plan-side">
        <BuildBlock build={build} />

        <label className="check">
          <input
            type="checkbox"
            checked={plan.options.extras}
            onChange={(e) => void window.poe.poe2.setOptions({ extras: e.target.checked })}
          />
          <span>Показывать необязательные шаги: гемы, валюта, вещи</span>
        </label>
        <small>
          Обязательные шаги и побочные с постоянным бонусом персонажу (очки умений, дух, сопротивления) в маршруте
          всегда.
        </small>

        <p className="hint">
          Шаг {Math.min(plan.position + 1, total)} из {total}. Позиция двигается сама, когда ты входишь в следующую зону;
          кликни по шагу, чтобы поправить вручную.
        </p>
        <p className="hint">
          Маршрут составлен по гайду ExileXP для патча 0.5: акты 1–4 и интерлюдии. После больших обновлений игры
          порядок зон может отличаться.
        </p>
      </aside>

      <div className="plan-main">
        {views.length > 1 && (
          <nav className="acts">
            {views.map((v) => (
              <button key={v} className={v === shown ? 'active' : ''} onClick={() => setView(v)}>
                {VIEW_LABELS[v]}
              </button>
            ))}
          </nav>
        )}
        {shown === 'route' && (
          <StepList
            steps={plan.steps}
            position={plan.position}
            onPosition={(index) => void window.poe.poe2.setPosition(index)}
            actLabel={(act) => labels.get(act) ?? `Акт ${act}`}
          />
        )}
        {shown === 'skills' && build && <SkillsView build={build} />}
        {shown === 'items' && build && <ItemsView build={build} />}
        {shown === 'notes' &&
          build &&
          (build.notes ? <pre className="pob-notes">{build.notes}</pre> : <p className="empty">Автор билда не оставил заметок.</p>)}
      </div>
    </div>
  )
}

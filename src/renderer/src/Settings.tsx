import { useEffect, useState } from 'react'
import { GAME_LABELS, GAMES, type AppConfig, type Game, type SessionState } from '@shared/api'
import type { UpdateState } from '@shared/update'
import { LogStatus } from './LogStatus'
import { UpdateStatus } from './UpdateBanner'

export function Settings({ session, update }: { session: SessionState; update: UpdateState }) {
  const [saved, setSaved] = useState<AppConfig | null>(null)
  const [logPath, setLogPath] = useState('')
  const [hotkey, setHotkey] = useState('')

  useEffect(() => {
    void window.poe.getConfig().then((config) => {
      setSaved(config)
      setLogPath(config.logPath)
      setHotkey(config.overlayHotkey)
    })
  }, [])

  if (!saved) return null

  const dirty = logPath.trim() !== saved.logPath || hotkey.trim() !== saved.overlayHotkey

  async function save(patch: Partial<AppConfig>): Promise<void> {
    const next = await window.poe.setConfig(patch)
    setSaved(next)
    setLogPath(next.logPath)
    setHotkey(next.overlayHotkey)
  }

  async function browse(): Promise<void> {
    const picked = await window.poe.pickLogFile()
    if (picked) await save({ logPath: picked })
  }

  async function detect(): Promise<void> {
    const next = await window.poe.detectLog()
    setSaved(next)
    setLogPath(next.logPath)
  }

  return (
    <form
      className="settings"
      onSubmit={(e) => {
        e.preventDefault()
        void save({ logPath, overlayHotkey: hotkey })
      }}
    >
      <label className="field">
        <span>Игра</span>
        <div className="field-row">
          <select
            value={saved.gameAuto ? 'auto' : saved.game}
            onChange={(e) =>
              void save(e.target.value === 'auto' ? { gameAuto: true } : { game: e.target.value as Game, gameAuto: false })
            }
          >
            <option value="auto">Определять по пути к Client.txt</option>
            {GAMES.map((game) => (
              <option key={game} value={game}>
                {GAME_LABELS[game]}
              </option>
            ))}
          </select>
        </div>
        <small>
          Сейчас: {GAME_LABELS[saved.game]}. Игра узнаётся по папке, в которой лежит лог (<code>Path of Exile 2</code>{' '}
          — вторая часть); если папка названа иначе, выбери игру сам.
        </small>
      </label>

      <label className="field">
        <span>Путь к Client.txt</span>
        <div className="field-row">
          <input
            value={logPath}
            onChange={(e) => setLogPath(e.target.value)}
            placeholder="…\steamapps\common\Path of Exile\logs\Client.txt"
            spellCheck={false}
          />
          <button type="button" onClick={() => void browse()}>
            Обзор…
          </button>
          <button type="button" onClick={() => void detect()}>
            Найти автоматически
          </button>
        </div>
        <small className={session.log.found ? 'ok' : 'bad'}>
          {session.log.found ? 'Файл найден, читаю.' : 'Файл не найден по этому пути.'}
        </small>
        <LogStatus log={session.log} />
        <small>
          {saved.logPathAuto
            ? 'Путь выбирается автоматически: из логов обеих игр берётся Client.txt, в который писали последним.'
            : 'Путь задан вручную.'}
        </small>
      </label>

      <label className="field">
        <span>Хоткей оверлея</span>
        <div className="field-row">
          <input value={hotkey} onChange={(e) => setHotkey(e.target.value)} placeholder="Shift+F" spellCheck={false} />
        </div>
        <small className={session.hotkey.registered ? 'ok' : 'bad'}>
          {session.hotkey.registered
            ? `Работает: ${session.hotkey.accelerator}.`
            : 'Не удалось назначить: сочетание занято другой программой или записано неверно.'}
        </small>
        <small>
          Формат — как <code>Shift+F</code>, <code>Ctrl+Alt+P</code>, <code>F6</code>. Пока приложение запущено,
          сочетание перехватывается во всех программах и до них не доходит.
        </small>
      </label>

      <section className="field">
        <span>Оверлей</span>
        <label className="check">
          <input
            type="checkbox"
            checked={saved.overlayPanelEnabled}
            onChange={(e) => void window.poe.setConfig({ overlayPanelEnabled: e.target.checked }).then(setSaved)}
          />
          <span>Показывать боковую панель (план актов, события). Полоска Sanctum и испытаний работает и без неё.</span>
        </label>
        <div className="actions">
          {session.overlay.editing ? (
            <button type="button" className="primary" onClick={() => void window.poe.editOverlay(null)}>
              Готово — закончить настройку
            </button>
          ) : (
            <>
              <button type="button" onClick={() => void window.poe.editOverlay('panel')}>
                Подвинуть боковую панель
              </button>
              <button type="button" onClick={() => void window.poe.editOverlay('bar')}>
                {session.game === 'poe2' ? 'Подвинуть полоску испытаний' : 'Подвинуть полоску Sanctum'}
              </button>
            </>
          )}
        </div>
        <small>
          В режиме настройки оверлей появляется поверх игры с рамкой: тяни за середину, чтобы подвинуть, за края —
          чтобы изменить размер. Полоска при этом показывает пример забега. Кнопка «Сбросить» на рамке возвращает
          место по умолчанию.
        </small>
        <small>
          Оверлей виден только если игра в режиме <b>Windowed Fullscreen</b> (Options → Graphics → Display Mode).
        </small>
      </section>

      <div className="actions">
        <button type="submit" className="primary" disabled={!dirty}>
          Сохранить
        </button>
      </div>

      <UpdateStatus update={update} />
    </form>
  )
}

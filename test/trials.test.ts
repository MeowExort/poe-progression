import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { classifyTrialArea, LOBBY_GRACE_MS, TrialTracker } from '../src/core/poe2/trials'
import { isOwnDeath } from '../src/main/session'
import { TrialsService, trialTotals } from '../src/main/trials'
import { trialDuration, type TrialRun, type TrialsView } from '../src/shared/trials'

const S = 1000

/** A tracker fed a list of [seconds, area id, seed], with every finished run collected. */
function track() {
  const finished: TrialRun[] = []
  const tracker = new TrialTracker({ onRun: (run) => void (run.outcome !== 'active' && finished.push(structuredClone(run))) })
  const feed = (areas: [number, string, string?][]): void => {
    for (const [at, areaId, seed] of areas) tracker.area(at * S, areaId, seed ?? `${areaId}@${at}`, 75)
  }
  return { tracker, finished, feed }
}

describe('classifyTrialArea', () => {
  it('tells the rooms, entrances and lobbies of the trials from everything else', () => {
    expect(classifyTrialArea('Sanctum_3')).toEqual({ role: 'room', kind: 'sekhemas', floor: 3, entrance: false })
    expect(classifyTrialArea('Sanctum_2_Foyer_1')).toEqual({ role: 'room', kind: 'sekhemas', floor: 2, entrance: true })
    expect(classifyTrialArea('G2_13')).toEqual({ role: 'lobby', kind: 'sekhemas' })
    expect(classifyTrialArea('G3_10_Airlock')).toEqual({ role: 'lobby', kind: 'chaos' })
    expect(classifyTrialArea('G3_10')).toEqual({ role: 'room', kind: 'chaos', floor: 1, entrance: false })
    for (const outside of ['G1_town', 'G3_5', 'HideoutFelled', 'MapSomething']) expect(classifyTrialArea(outside)).toEqual({ role: 'outside' })
    expect(classifyTrialArea('SomethingElse')).toEqual({ role: 'unknown' })
  })
})

describe('TrialTracker: Trial of the Sekhemas', () => {
  it('times the rooms and floors of a run and closes it on leaving', () => {
    const { tracker, finished, feed } = track()
    feed([
      [0, 'G2_13'],
      [10, 'Sanctum_1_Foyer_2'],
      [15, 'Sanctum_1'],
      [45, 'Sanctum_1'],
      [100, 'Sanctum_2_Foyer_1'],
      [104, 'Sanctum_2']
    ])
    expect(tracker.active).toMatchObject({ room: 4, since: 104 * S })
    expect(tracker.active?.run.rooms.map((room) => [room.floor, room.entrance, room.ms / S])).toEqual([
      [1, true, 5],
      [1, false, 30],
      [1, false, 55],
      [2, true, 4],
      [2, false, 0]
    ])
    feed([[164, 'HideoutFelled']])
    expect(tracker.active).toBeNull()
    expect(finished).toHaveLength(1)
    expect(finished[0]).toMatchObject({ kind: 'sekhemas', outcome: 'completed', startedAt: 10 * S, endedAt: 164 * S, level: 75, deaths: 0 })
    expect(trialDuration(finished[0])).toBe(154 * S)
  })

  it('takes the same instance entered again for the same room', () => {
    const { tracker, feed } = track()
    feed([
      [0, 'Sanctum_1_Foyer_1', 'a'],
      [5, 'Sanctum_1', 'b'],
      [20, 'Sanctum_1', 'b']
    ])
    expect(tracker.active?.run.rooms).toHaveLength(2)
    expect(tracker.active?.run.rooms[1].ms).toBe(15 * S)
  })

  it('counts a run with a death as failed, closing it once the player is out', () => {
    const { tracker, finished, feed } = track()
    feed([
      [0, 'Sanctum_1_Foyer_1'],
      [5, 'Sanctum_1']
    ])
    tracker.death(50 * S)
    expect(tracker.active?.run.deaths).toBe(1)
    feed([[55, 'G2_13']])
    expect(finished).toMatchObject([{ outcome: 'failed', endedAt: 55 * S, deaths: 1 }])
    expect(finished[0].rooms[1].ms).toBe(50 * S)
  })

  it('lets a run wait in the lobby between floors, and closes it when it has waited too long', () => {
    const { tracker, finished, feed } = track()
    feed([
      [0, 'Sanctum_1_Foyer_1'],
      [5, 'Sanctum_1'],
      [60, 'G2_13'],
      [70, 'Sanctum_2_Foyer_1']
    ])
    expect(finished).toHaveLength(0)
    expect(tracker.active?.run.transitMs).toBe(10 * S)
    feed([[90, 'G2_13']])
    tracker.idle(90 * S + LOBBY_GRACE_MS - 1)
    expect(tracker.active).not.toBeNull()
    tracker.idle(90 * S + LOBBY_GRACE_MS)
    // The run ended when the player came out, not when the app gave up waiting.
    expect(finished).toMatchObject([{ outcome: 'completed', endedAt: 90 * S }])
  })

  it('starts a new run when the first floor is entered anew', () => {
    const { finished, feed, tracker } = track()
    feed([
      [0, 'Sanctum_1_Foyer_1'],
      [5, 'Sanctum_1'],
      [40, 'Sanctum_2_Foyer_1'],
      [45, 'Sanctum_2'],
      [80, 'G2_13'],
      [85, 'Sanctum_1_Foyer_3']
    ])
    expect(finished).toMatchObject([{ startedAt: 0, endedAt: 80 * S }])
    expect(tracker.active?.run).toMatchObject({ startedAt: 85 * S, rooms: [{ floor: 1, entrance: true }] })
  })

  it('carries a run over a restart', () => {
    const first = track()
    first.feed([
      [0, 'Sanctum_1_Foyer_1'],
      [5, 'Sanctum_1']
    ])
    const second = track()
    second.tracker.restore(JSON.parse(JSON.stringify(first.tracker.state())))
    second.feed([[35, 'Sanctum_1']])
    expect(second.tracker.active?.run.rooms.map((room) => room.ms / S)).toEqual([5, 30, 0])
  })
})

describe('TrialTracker: Trial of Chaos', () => {
  it('counts every instance as a round and ends the run back in the temple', () => {
    const { tracker, finished, feed } = track()
    feed([
      [0, 'G3_5'],
      [10, 'G3_10_Airlock'],
      [20, 'G3_10'],
      [80, 'G3_10'],
      [150, 'G3_10']
    ])
    expect(tracker.active?.run).toMatchObject({ kind: 'chaos', rooms: [{ ms: 60 * S }, { ms: 70 * S }, { ms: 0 }] })
    feed([[200, 'G3_10_Airlock']])
    expect(finished).toMatchObject([{ kind: 'chaos', outcome: 'completed', startedAt: 20 * S, endedAt: 200 * S }])
    expect(tracker.active).toBeNull()
    // The next entry from the temple is another run.
    feed([[230, 'G3_10']])
    expect(tracker.active?.run.startedAt).toBe(230 * S)
  })

  it('takes an area it has no name for inside a run for the next round, but never starts a run on one', () => {
    const { tracker, feed } = track()
    feed([[0, 'NobodyKnows']])
    expect(tracker.active).toBeNull()
    feed([
      [10, 'G3_10'],
      [50, 'NobodyKnows']
    ])
    expect(tracker.active?.run.rooms.map((room) => room.areaId)).toEqual(['G3_10', 'NobodyKnows'])
  })

  it('fails a run on a death and lets the player overrule the outcome', () => {
    const lost = track()
    lost.feed([[0, 'G3_10']])
    lost.tracker.death(30 * S)
    lost.feed([[40, 'G3_town']])
    expect(lost.finished).toMatchObject([{ outcome: 'failed', outcomeSetByPlayer: false }])

    const said = track()
    said.feed([[0, 'G3_10']])
    said.tracker.end(30 * S, 'failed')
    expect(said.finished).toMatchObject([{ outcome: 'failed', endedAt: 30 * S, outcomeSetByPlayer: true }])
  })

  it('closes a run of one trial when the other begins', () => {
    const { finished, feed, tracker } = track()
    feed([
      [0, 'G3_10'],
      [30, 'Sanctum_1_Foyer_1']
    ])
    expect(finished).toMatchObject([{ kind: 'chaos', endedAt: 30 * S }])
    expect(tracker.active?.run.kind).toBe('sekhemas')
  })
})

describe('TrialsService', () => {
  function setup() {
    const root = mkdtempSync(join(tmpdir(), 'poe-trials-'))
    let now = 1000 * S
    const views: TrialsView[] = []
    const make = () =>
      new TrialsService({
        runsFile: join(root, 'runs.json'),
        stateFile: join(root, 'state.json'),
        now: () => now,
        onChange: (view) => views.push(view)
      })
    return { make, views, setNow: (seconds: number) => (now = seconds * S) }
  }
  /** One short Trial of Chaos run of two rounds, starting at the given second. */
  const chaosRun = (service: TrialsService, at: number, died = false): void => {
    service.onArea(at * S, 'G3_10', `a${at}`, 60)
    service.onArea((at + 30) * S, 'G3_10', `b${at}`, 60)
    if (died) service.onDeath((at + 50) * S)
    service.onArea((at + 60) * S, 'G3_10_Airlock', 'lobby', 60)
  }

  it('keeps the history and the run in progress between launches', () => {
    const { make } = setup()
    const service = make()
    chaosRun(service, 1100)
    service.onArea(1300 * S, 'Sanctum_1_Foyer_1', 'x', 75)
    service.onArea(1305 * S, 'Sanctum_1', 'y', 75)
    expect(service.inRun).toBe(true)

    const reopened = make()
    expect(reopened.view().runs).toMatchObject([{ kind: 'chaos', outcome: 'completed' }])
    expect(reopened.view().active).toMatchObject({ run: { kind: 'sekhemas' }, room: 1, since: 1305 * S })
  })

  it('counts statistics per trial, for the session and for all time', () => {
    const { make, setNow } = setup()
    const service = make()
    chaosRun(service, 1100)
    chaosRun(service, 1200, true)
    let stats = service.view().stats
    expect(stats.chaos.session).toMatchObject({ runs: 2, completed: 1, failed: 1, avgRunMs: 60 * S, avgRoomMs: 30 * S, totalMs: 120 * S })
    expect(stats.chaos.session.fastest).toMatchObject({ runId: 1100 * S, durationMs: 60 * S })
    expect(stats.sekhemas.allTime).toMatchObject({ runs: 0, avgRunMs: null, fastest: null })

    setNow(2000)
    service.newSession()
    stats = service.view().stats
    expect(stats.chaos.session.runs).toBe(0)
    expect(stats.chaos.allTime.runs).toBe(2)
  })

  it('lets the player correct an outcome and delete a run', () => {
    const { make } = setup()
    const service = make()
    chaosRun(service, 1100)
    service.setOutcome(1100 * S, 'failed')
    expect(service.view().runs).toMatchObject([{ outcome: 'failed', outcomeSetByPlayer: true }])
    expect(make().view().stats.chaos.allTime.failed).toBe(1)
    service.deleteRun(1100 * S)
    expect(make().view().runs).toEqual([])
  })

  it('closes a run waiting in the lobby on its own, and one the player ends by hand', () => {
    const { make, setNow } = setup()
    const service = make()
    service.onArea(1100 * S, 'Sanctum_1_Foyer_1', 'x', 75)
    service.onArea(1105 * S, 'Sanctum_1', 'y', 75)
    service.onArea(1150 * S, 'G2_13', 'z', 28)
    setNow(1160)
    service.tick()
    expect(service.inRun).toBe(true)
    setNow(1150 + LOBBY_GRACE_MS / S)
    service.tick()
    expect(service.inRun).toBe(false)
    expect(service.view().runs).toMatchObject([{ kind: 'sekhemas', endedAt: 1150 * S }])

    service.onArea(1300 * S, 'G3_10', 'q', 60)
    setNow(1340)
    service.endActive('failed')
    expect(service.view().runs[0]).toMatchObject({ kind: 'chaos', outcome: 'failed', endedAt: 1340 * S })
  })

  it('does not keep a look through the door as a run', () => {
    const { make } = setup()
    const service = make()
    service.onArea(1100 * S, 'Sanctum_1_Foyer_1', 'x', 75)
    service.onArea(1110 * S, 'G2_town', 't', 28)
    expect(service.view()).toMatchObject({ active: null, runs: [] })
  })

  it('tells the windows about areas only when a run is concerned', () => {
    const { make, views } = setup()
    const service = make()
    service.onArea(1100 * S, 'G1_2', 'x', 2)
    expect(views).toHaveLength(0)
    service.onArea(1110 * S, 'G3_10', 'y', 60)
    expect(views.at(-1)?.active).not.toBeNull()
  })
})

describe('trialTotals', () => {
  it('leaves entrances out of the room average', () => {
    const run: TrialRun = {
      id: 1,
      kind: 'sekhemas',
      startedAt: 1,
      endedAt: 2,
      outcome: 'completed',
      level: 75,
      rooms: [
        { areaId: 'Sanctum_1_Foyer_1', floor: 1, entrance: true, ms: 5 * S },
        { areaId: 'Sanctum_1', floor: 1, entrance: false, ms: 20 * S },
        { areaId: 'Sanctum_1', floor: 1, entrance: false, ms: 40 * S }
      ],
      transitMs: 0,
      deaths: 0,
      outcomeSetByPlayer: false
    }
    expect(trialTotals([run])).toMatchObject({ avgRoomMs: 30 * S, avgRunMs: 65 * S })
  })
})

describe('isOwnDeath', () => {
  it("takes the character's own name once it is known, and a one-word name until then", () => {
    expect(isOwnDeath('Exile', 'Exile')).toBe(true)
    expect(isOwnDeath('Exile', 'Friend')).toBe(false)
    expect(isOwnDeath('Exile', 'Doryani')).toBe(false)
    expect(isOwnDeath(null, 'Exile')).toBe(true)
    expect(isOwnDeath(null, 'The Bloated Miller')).toBe(false)
  })
})

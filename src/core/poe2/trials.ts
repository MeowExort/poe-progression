import type { TrialKind, TrialRun } from '@shared/trials'
import { zoneOfArea } from './route'

/**
 * Recognises runs of the two Path of Exile 2 trials from the areas seen in the game log.
 *
 * What the log shows (area ids):
 *   Trial of the Sekhemas
 *     G2_13                    the place the trial is entered from
 *     Sanctum_<floor>_Foyer_<n>  the entrance of a floor
 *     Sanctum_<floor>          the rooms of a floor, each a new instance
 *   Trial of Chaos
 *     G3_10_Airlock            the Temple of Chaos, where the trial is entered from
 *     G3_10                    the rounds of the trial, each a new instance
 * Any area the app has no name for that is entered from within a Trial of Chaos counts as one
 * more round of it: the ids of the endgame trial are not all known.
 *
 * The log has no line for a run being won or lost. A run in which the character died counts as
 * failed, any other as completed, and the player can correct either.
 */

export type TrialArea =
  | { role: 'room'; kind: TrialKind; floor: number; entrance: boolean }
  | { role: 'lobby'; kind: TrialKind }
  /** A town, a hideout, a campaign zone, a map: somewhere a trial is not. */
  | { role: 'outside' }
  /** An area the app knows nothing about. */
  | { role: 'unknown' }

const SEKHEMA_ROOM = /^Sanctum_(\d+)$/
const SEKHEMA_ENTRANCE = /^Sanctum_(\d+)_Foyer_\d+$/
const SEKHEMA_LOBBY = 'G2_13'
const CHAOS_ROOM = 'G3_10'
const CHAOS_LOBBY = 'G3_10_Airlock'

export function classifyTrialArea(areaId: string): TrialArea {
  const room = SEKHEMA_ROOM.exec(areaId)
  if (room) return { role: 'room', kind: 'sekhemas', floor: +room[1], entrance: false }
  const entrance = SEKHEMA_ENTRANCE.exec(areaId)
  if (entrance) return { role: 'room', kind: 'sekhemas', floor: +entrance[1], entrance: true }
  if (areaId === SEKHEMA_LOBBY) return { role: 'lobby', kind: 'sekhemas' }
  if (areaId === CHAOS_LOBBY) return { role: 'lobby', kind: 'chaos' }
  if (areaId === CHAOS_ROOM) return { role: 'room', kind: 'chaos', floor: 1, entrance: false }
  if (/hideout/i.test(areaId) || /_town$/i.test(areaId) || /^Map/i.test(areaId) || zoneOfArea(areaId)) return { role: 'outside' }
  return { role: 'unknown' }
}

/** A run left waiting in the lobby this long is over: nobody stands there between floors. */
export const LOBBY_GRACE_MS = 45_000

type Where = { kind: 'room'; room: number } | { kind: 'lobby' } | { kind: 'outside' }

/** Everything the tracker knows about a run in progress, to carry it over a restart. */
export interface TrialTrackerState {
  run: TrialRun
  where: Where
  since: number
  lastSeed: string | null
}

export interface TrialTrackerOptions {
  /** Called whenever the run in progress changes, and once more when it ends. */
  onRun?: (run: TrialRun) => void
}

export class TrialTracker {
  private run: TrialRun | null = null
  private where: Where = { kind: 'outside' }
  private since = 0
  /** Seed of the room the player was last in: the same one again is the same room. */
  private lastSeed: string | null = null

  constructor(private readonly options: TrialTrackerOptions = {}) {}

  /** The run in progress and where its clock is running, for live timers. */
  get active(): { run: TrialRun; room: number | null; since: number } | null {
    if (!this.run) return null
    return { run: this.run, room: this.where.kind === 'room' ? this.where.room : null, since: this.since }
  }

  state(): TrialTrackerState | null {
    if (!this.run) return null
    return structuredClone({ run: this.run, where: this.where, since: this.since, lastSeed: this.lastSeed })
  }

  restore(state: TrialTrackerState): void {
    const copy = structuredClone(state)
    this.run = copy.run
    this.where = copy.where
    this.since = copy.since
    this.lastSeed = copy.lastSeed
  }

  /** Feed every area the player enters, in order. */
  area(ts: number, areaId: string, seed: string, level: number | null = null): void {
    let area = classifyTrialArea(areaId)
    // Inside a Trial of Chaos an area nobody has a name for is taken for its next round.
    if (area.role === 'unknown') {
      area = this.run?.kind === 'chaos' && this.where.kind !== 'outside' ? { role: 'room', kind: 'chaos', floor: 1, entrance: false } : { role: 'outside' }
    }
    this.tick(ts)

    if (area.role === 'room') {
      if (this.run && this.startsOver(area, seed)) this.finish(this.where.kind === 'lobby' ? this.since : ts)
      if (!this.run) {
        this.run = {
          id: ts,
          kind: area.kind,
          startedAt: ts,
          endedAt: null,
          outcome: 'active',
          level,
          rooms: [],
          transitMs: 0,
          deaths: 0,
          outcomeSetByPlayer: false
        }
        this.lastSeed = null
      }
      const run = this.run
      // The stop in the lobby turned out to be one between floors.
      if (this.where.kind === 'lobby') run.transitMs += Math.max(0, ts - this.since)
      if (seed !== this.lastSeed || !run.rooms.length) run.rooms.push({ areaId, floor: area.floor, entrance: area.entrance, ms: 0 })
      this.lastSeed = seed
      this.where = { kind: 'room', room: run.rooms.length - 1 }
      this.since = ts
      return this.emit()
    }

    if (!this.run) {
      this.where = { kind: 'outside' }
      return
    }
    // The lobby of the Sekhemas may be a stop between floors, so a run without a death waits
    // there a little before it is closed. The rounds of the Trial of Chaos follow one another.
    if (area.role === 'lobby' && area.kind === 'sekhemas' && this.run.kind === 'sekhemas' && this.run.deaths === 0) {
      this.where = { kind: 'lobby' }
      this.since = ts
      return this.emit()
    }
    this.finish(this.where.kind === 'lobby' ? this.since : ts)
  }

  /** Call when the character dies. In a trial that is the end of the run. */
  death(ts: number): void {
    if (!this.run || this.where.kind !== 'room') return
    this.tick(ts)
    this.run.deaths++
    this.emit()
  }

  /** Call now and then: closes a run that was left waiting in the lobby. */
  idle(ts: number): void {
    if (this.run && this.where.kind === 'lobby' && ts - this.since >= LOBBY_GRACE_MS) this.finish(this.since)
  }

  /** Closes the run in progress as the player says it ended. */
  end(ts: number, outcome: 'completed' | 'failed'): void {
    if (!this.run) return
    this.tick(ts)
    this.run.outcomeSetByPlayer = true
    this.finish(this.where.kind === 'lobby' ? this.since : ts, outcome)
  }

  // ── internals ──

  /** True when entering this room means a new run began, not that the one in progress goes on. */
  private startsOver(area: Extract<TrialArea, { role: 'room' }>, seed: string): boolean {
    const run = this.run!
    if (run.kind !== area.kind) return true
    // A death ends a trial: whatever room follows belongs to another attempt.
    if (run.deaths > 0 && seed !== this.lastSeed) return true
    if (run.kind === 'chaos') return this.where.kind === 'lobby'
    const reached = run.rooms.reduce((highest, room) => Math.max(highest, room.floor), 0)
    return area.floor < reached || (area.floor === 1 && area.entrance && reached >= 1 && seed !== this.lastSeed && run.rooms.some((room) => !room.entrance))
  }

  private finish(ts: number, outcome?: 'completed' | 'failed'): void {
    const run = this.run
    if (!run) return
    run.outcome = outcome ?? (run.deaths > 0 ? 'failed' : 'completed')
    run.endedAt = ts
    this.run = null
    this.lastSeed = null
    this.where = { kind: 'outside' }
    this.since = ts
    this.options.onRun?.(run)
  }

  /** Adds the time since the last event to whatever the player was in. */
  private tick(ts: number): void {
    const run = this.run
    if (run && this.where.kind === 'room') {
      run.rooms[this.where.room].ms += Math.max(0, ts - this.since)
      this.since = ts
    }
    // Time in the lobby only counts once the run goes on from there: see `area`.
  }

  private emit(): void {
    if (this.run) this.options.onRun?.(this.run)
  }
}

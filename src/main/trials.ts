import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { TrialTracker, type TrialTrackerState } from '@core/poe2/trials'
import { TRIAL_KINDS, trialDuration, type TrialKind, type TrialRun, type TrialTotals, type TrialsView } from '@shared/trials'

/** Runs kept in the history file; older ones drop off. */
const HISTORY_LIMIT = 2000
/** Runs sent to the windows. */
const SHOWN_LIMIT = 300

export interface TrialsOptions {
  /** Finished runs. */
  runsFile: string | null
  /** The run in progress, so that a restart mid-run loses nothing. */
  stateFile: string | null
  now?: () => number
  onChange?: (view: TrialsView) => void
}

/** Figures over finished runs of one trial. */
export function trialTotals(runs: TrialRun[]): TrialTotals {
  const completed = runs.filter((run) => run.outcome === 'completed')
  const rooms = runs.flatMap((run) => run.rooms.filter((room) => !room.entrance))
  const fastest = completed.reduce<TrialRun | null>((best, run) => (!best || trialDuration(run) < trialDuration(best) ? run : best), null)
  return {
    runs: runs.length,
    completed: completed.length,
    failed: runs.length - completed.length,
    avgRunMs: completed.length ? completed.reduce((sum, run) => sum + trialDuration(run), 0) / completed.length : null,
    avgRoomMs: rooms.length ? rooms.reduce((sum, room) => sum + room.ms, 0) / rooms.length : null,
    totalMs: runs.reduce((sum, run) => sum + trialDuration(run), 0),
    fastest: fastest ? { runId: fastest.id, startedAt: fastest.startedAt, durationMs: trialDuration(fastest) } : null
  }
}

/** Follows runs of the Trial of the Sekhemas and the Trial of Chaos and keeps their history. */
export class TrialsService {
  private readonly tracker: TrialTracker
  /** Finished runs, oldest first. */
  private runs: TrialRun[]
  private sessionStartedAt: number
  private readonly now: () => number

  constructor(private readonly options: TrialsOptions) {
    this.now = options.now ?? Date.now
    this.sessionStartedAt = this.now()
    this.runs = readRuns(options.runsFile)
    this.tracker = new TrialTracker({ onRun: (run) => this.onRun(run) })
    const state = readState(options.stateFile)
    if (state) this.tracker.restore(state)
  }

  view(): TrialsView {
    const session = this.runs.filter((run) => run.startedAt >= this.sessionStartedAt)
    const stats = {} as TrialsView['stats']
    for (const kind of TRIAL_KINDS) {
      const of = (runs: TrialRun[]): TrialRun[] => runs.filter((run) => run.kind === kind)
      stats[kind] = { session: trialTotals(of(session)), allTime: trialTotals(of(this.runs)) }
    }
    return {
      active: this.tracker.active,
      runs: this.runs.slice(-SHOWN_LIMIT).reverse(),
      sessionStartedAt: this.sessionStartedAt,
      stats
    }
  }

  /** True while a run is on: the overlay shows its bar then. */
  get inRun(): boolean {
    return this.tracker.active !== null
  }

  onArea(ts: number, areaId: string, seed: string, level: number | null): void {
    const before = this.tracker.active
    this.tracker.area(ts, areaId, seed, level)
    // An area that concerns no run changes nothing worth telling the windows about.
    if (before || this.tracker.active) this.changed()
  }

  onDeath(ts: number): void {
    this.tracker.death(ts)
  }

  /** Call every few seconds: a run left in the lobby is closed after a while. */
  tick(): void {
    if (!this.tracker.active) return
    this.tracker.idle(this.now())
  }

  endActive(outcome: 'completed' | 'failed'): void {
    this.tracker.end(this.now(), outcome)
  }

  setOutcome(runId: number, outcome: 'completed' | 'failed'): void {
    const run = this.runs.find((entry) => entry.id === runId)
    if (!run || (run.outcome === outcome && run.outcomeSetByPlayer)) return
    run.outcome = outcome
    run.outcomeSetByPlayer = true
    this.saveRuns()
    this.changed()
  }

  deleteRun(runId: number): void {
    const kept = this.runs.filter((run) => run.id !== runId)
    if (kept.length === this.runs.length) return
    this.runs = kept
    this.saveRuns()
    this.changed()
  }

  newSession(): void {
    this.sessionStartedAt = this.now()
    this.changed()
  }

  private onRun(run: TrialRun): void {
    if (run.outcome !== 'active') {
      // A run of nothing but an entrance is a look through the door, not a run.
      if (run.rooms.some((room) => !room.entrance)) {
        this.runs.push(run)
        if (this.runs.length > HISTORY_LIMIT) this.runs.splice(0, this.runs.length - HISTORY_LIMIT)
        this.saveRuns()
      }
    }
    this.changed()
  }

  private changed(): void {
    write(this.options.stateFile, this.tracker.state())
    this.options.onChange?.(this.view())
  }

  private saveRuns(): void {
    write(this.options.runsFile, this.runs)
  }
}

function write(file: string | null, value: unknown): void {
  if (!file) return
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(value))
  } catch {
    // The history then lasts until the app is closed.
  }
}

function isRun(value: unknown): value is TrialRun {
  const run = value as Partial<TrialRun> | null
  return (
    !!run &&
    typeof run.id === 'number' &&
    TRIAL_KINDS.includes(run.kind as TrialKind) &&
    typeof run.startedAt === 'number' &&
    Array.isArray(run.rooms) &&
    run.rooms.every((room) => room && typeof room.ms === 'number' && typeof room.floor === 'number')
  )
}

function readRuns(file: string | null): TrialRun[] {
  if (!file) return []
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
    return Array.isArray(raw) ? raw.filter(isRun).filter((run) => run.outcome !== 'active') : []
  } catch {
    return []
  }
}

function readState(file: string | null): TrialTrackerState | null {
  if (!file) return null
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<TrialTrackerState> | null
    return raw && isRun(raw.run) && raw.where && typeof raw.since === 'number' ? (raw as TrialTrackerState) : null
  } catch {
    return null
  }
}

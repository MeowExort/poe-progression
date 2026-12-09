/** The two Path of Exile 2 trials the app tracks runs of. */
export const TRIAL_KINDS = ['sekhemas', 'chaos'] as const
export type TrialKind = (typeof TRIAL_KINDS)[number]

export const TRIAL_LABELS: Record<TrialKind, string> = { sekhemas: 'Испытание Сехем', chaos: 'Испытание Хаосом' }

export type TrialOutcome = 'active' | 'completed' | 'failed'

/** One room of a run: a room of a Sekhema floor, or a round of the Trial of Chaos. */
export interface TrialRoom {
  /** The game's id of the area, kept so that an unexpected one can be told from the run list. */
  areaId: string
  /** The floor of the Trial of the Sekhemas the room is on; 1 throughout the Trial of Chaos. */
  floor: number
  /** True for the entrance of a Sekhema floor: time passes there, but it is not a room to clear. */
  entrance: boolean
  ms: number
}

export interface TrialRun {
  /** Start time; identifies the run. */
  id: number
  kind: TrialKind
  startedAt: number
  endedAt: number | null
  outcome: TrialOutcome
  /** The level of the areas of the run; null when the log did not say. */
  level: number | null
  rooms: TrialRoom[]
  /** Time between rooms spent in the trial's lobby. */
  transitMs: number
  /** Times the character died during the run. */
  deaths: number
  /** True once the player set the outcome by hand: the app no longer guesses it. */
  outcomeSetByPlayer: boolean
}

/** Figures over a set of finished runs of one trial. */
export interface TrialTotals {
  runs: number
  completed: number
  failed: number
  /** Average length of a completed run. */
  avgRunMs: number | null
  /** Average time in a room, entrances apart. */
  avgRoomMs: number | null
  /** Time spent in these runs. */
  totalMs: number
  /** The shortest completed run. */
  fastest: { runId: number; startedAt: number; durationMs: number } | null
}

export interface TrialsView {
  /** The run in progress; `room` is the index of the room the clock is running in since `since`, null between rooms. */
  active: { run: TrialRun; room: number | null; since: number } | null
  /** Finished runs, newest first. */
  runs: TrialRun[]
  sessionStartedAt: number
  stats: Record<TrialKind, { session: TrialTotals; allTime: TrialTotals }>
}

export interface TrialsApi {
  get(): Promise<TrialsView>
  onChange(listener: (view: TrialsView) => void): () => void
  /** Closes the run in progress with the given outcome: the log does not always show how a run ends. */
  endActive(outcome: 'completed' | 'failed'): Promise<void>
  /** Corrects how a finished run ended. */
  setOutcome(runId: number, outcome: 'completed' | 'failed'): Promise<void>
  /** Removes a finished run from the history and from every statistic, for good. */
  deleteRun(runId: number): Promise<void>
  /** Starts counting session statistics from now. */
  newSession(): Promise<void>
}

export const TRIALS_IPC = {
  get: 'trials:get',
  state: 'trials:state',
  endActive: 'trials:end-active',
  setOutcome: 'trials:set-outcome',
  deleteRun: 'trials:delete-run',
  newSession: 'trials:new-session'
} as const

/** Length of a run: its rooms and the lobby time between them. */
export function trialDuration(run: TrialRun): number {
  return run.rooms.reduce((sum, room) => sum + room.ms, 0) + run.transitMs
}

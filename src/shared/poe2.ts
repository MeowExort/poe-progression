import type { PobItemSet, PobSkillSet, RouteStep } from './plan'

/** One act of the Path of Exile 2 campaign, or the interludes after the last of them. */
export interface Poe2Act {
  /** The number the steps carry in `act`. */
  act: number
  /** "Акт 1", "Интерлюдии". */
  label: string
  title: string
}

export interface Poe2RouteOptions {
  /**
   * Side steps that give gems, currency and gear. Steps the campaign needs, and side steps
   * with a permanent bonus to the character, are in the route either way.
   */
  extras: boolean
}

/** A build imported from Path of Building for Path of Exile 2. */
export interface Poe2Build {
  /** "Monk", "Sorceress"…; null when the build names a class the app does not know. */
  className: string | null
  ascendancy: string | null
  level: number | null
  /** Each group is one skill gem with its supports. */
  skillSets: PobSkillSet[]
  itemSets: PobItemSet[]
  /** Passive points the build's largest tree spends. */
  passives: number
  notes: string
}

export interface Poe2PlanView {
  options: Poe2RouteOptions
  acts: Poe2Act[]
  steps: RouteStep[]
  /** Index of the first step that is not done yet; equals steps.length when the campaign is finished. */
  position: number
  /** The zone the route waits for the player in, when the game log shows them elsewhere; null otherwise. */
  awaitedIn: string | null
  build: Poe2Build | null
}

export interface Poe2Api {
  get(): Promise<Poe2PlanView>
  onChange(listener: (plan: Poe2PlanView) => void): () => void
  setOptions(patch: Partial<Poe2RouteOptions>): Promise<void>
  setPosition(position: number): Promise<void>
  /** Moves forward or back by whole zones. */
  moveGroup(delta: number): Promise<void>
  /** Imports a Path of Building code. Resolves to an error message, or null on success. */
  importPob(code: string): Promise<string | null>
  clearPob(): Promise<void>
}

export const POE2_IPC = {
  get: 'poe2:get',
  state: 'poe2:state',
  setOptions: 'poe2:set-options',
  setPosition: 'poe2:set-position',
  moveGroup: 'poe2:move-group',
  importPob: 'poe2:import-pob',
  clearPob: 'poe2:clear-pob'
} as const

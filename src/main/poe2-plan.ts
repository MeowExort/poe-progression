import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { PobError } from '@core/pob/parse'
import { parsePob2Code } from '@core/poe2/pob'
import { advancePoe2, buildPoe2Route, DEFAULT_POE2_OPTIONS, expectedZone, sameZone, zoneOfArea, type Poe2Route } from '@core/poe2/route'
import { groupEnd, previousGroupStart } from '@core/route/groups'
import type { Poe2Build, Poe2PlanView, Poe2RouteOptions } from '@shared/poe2'

interface StoredPoe2Plan {
  options: Poe2RouteOptions
  position: number
  /** The imported Path of Building code, kept verbatim so it can be re-read after updates. */
  pobCode: string | null
}

/** The player's progress through the Path of Exile 2 campaign, and the build imported for it. */
export class Poe2PlanStore {
  private stored: StoredPoe2Plan
  private route: Poe2Route
  private pob: Poe2Build | null = null
  /** The zone the game log last showed the player in; null until it shows one the route knows. */
  private zone: string | null = null
  /** The area the game is loading, when its id says nothing: the name that follows then decides. */
  private unnamedArea = false

  constructor(
    private readonly file: string | null,
    private readonly onChange: (view: Poe2PlanView) => void = () => {}
  ) {
    this.stored = file ? load(file) : { options: { ...DEFAULT_POE2_OPTIONS }, position: 0, pobCode: null }
    if (this.stored.pobCode) {
      try {
        this.pob = parsePob2Code(this.stored.pobCode)
      } catch {
        this.stored.pobCode = null
      }
    }
    this.route = buildPoe2Route(this.stored.options)
    this.stored.position = clamp(this.stored.position, this.route.steps.length)
  }

  view(): Poe2PlanView {
    const expected = expectedZone(this.route, this.stored.position)
    return {
      options: this.stored.options,
      acts: this.route.acts,
      steps: this.route.steps,
      position: this.stored.position,
      awaitedIn: expected && this.zone && !sameZone(expected, this.zone) ? expected : null,
      build: this.pob
    }
  }

  /** The imported build, for the loot filter. */
  get build(): Poe2Build | null {
    return this.pob
  }

  /** Called when the game log shows an area being loaded, with the game's own id of it. */
  enterArea(areaId: string): void {
    const zone = zoneOfArea(areaId)
    this.unnamedArea = zone === null
    if (zone) this.enterZone(zone)
  }

  /**
   * Called with the name the game shows on entering an area. It only matters for an area whose
   * id the route does not know, and only helps a game played in English: ids are what works in any language.
   */
  enterNamed(name: string): void {
    if (!this.unnamedArea) return
    this.unnamedArea = false
    this.enterZone(name)
  }

  private enterZone(zone: string): void {
    const position = advancePoe2(this.route, this.stored.position, zone)
    // A town or hideout the route does not expect is a trip to sell loot: nothing to remark on.
    const known = this.route.blocks.some((block) => sameZone(block.zone, zone))
    const changed = known && this.zone !== zone
    if (known) this.zone = zone
    if (position !== this.stored.position) this.move(position)
    else if (changed) this.onChange(this.view())
  }

  setOptions(patch: Partial<Poe2RouteOptions>): void {
    const options: Poe2RouteOptions = {
      extras: typeof patch.extras === 'boolean' ? patch.extras : this.stored.options.extras
    }
    // Stay in the same zone of the same act when steps appear or go away.
    const current = this.route.steps[this.stored.position]
    const finished = this.route.steps.length > 0 && this.stored.position >= this.route.steps.length
    this.stored.options = options
    this.route = buildPoe2Route(options)
    if (finished) this.stored.position = this.route.steps.length
    else if (current) {
      // The zone may have held nothing but side steps: go on to the first one after it that is left.
      const order = [...new Set(buildPoe2Route({ extras: true }).steps.map((step) => step.areaId))]
      const zones = order.slice(Math.max(0, order.indexOf(current.areaId)))
      const kept = zones.map((zone) => this.route.steps.findIndex((step) => step.areaId === zone)).find((index) => index !== -1)
      this.stored.position = kept ?? this.route.steps.length
    }
    this.commit()
  }

  setPosition(position: number): void {
    this.move(clamp(Math.round(position), this.route.steps.length))
  }

  moveGroup(delta: number): void {
    let position = this.stored.position
    for (let i = 0; i < Math.abs(delta); i++) {
      position = delta > 0 ? groupEnd(this.route.steps, position) : previousGroupStart(this.route.steps, position)
    }
    this.move(position)
  }

  /** Imports a Path of Building code. Returns an error message for the player, or null on success. */
  importPob(code: string): string | null {
    let pob: Poe2Build
    try {
      pob = parsePob2Code(code)
    } catch (error) {
      return error instanceof PobError ? error.message : 'Не удалось прочитать код Path of Building.'
    }
    this.pob = pob
    this.stored.pobCode = code.replace(/\s+/g, '')
    this.commit()
    return null
  }

  clearPob(): void {
    if (!this.pob) return
    this.pob = null
    this.stored.pobCode = null
    this.commit()
  }

  private move(position: number): void {
    if (position === this.stored.position) return
    this.stored.position = position
    this.commit()
  }

  private commit(): void {
    if (this.file) {
      try {
        mkdirSync(dirname(this.file), { recursive: true })
        writeFileSync(this.file, JSON.stringify(this.stored, null, 2))
      } catch {
        // Losing the saved plan is not worth crashing the overlay mid-game.
      }
    }
    this.onChange(this.view())
  }
}

function clamp(position: number, length: number): number {
  return Number.isFinite(position) ? Math.min(Math.max(0, position), length) : 0
}

function load(file: string): StoredPoe2Plan {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<StoredPoe2Plan>
    return {
      options: { extras: raw.options?.extras !== false },
      position: typeof raw.position === 'number' ? raw.position : 0,
      pobCode: typeof raw.pobCode === 'string' ? raw.pobCode : null
    }
  } catch {
    return { options: { ...DEFAULT_POE2_OPTIONS }, position: 0, pobCode: null }
  }
}

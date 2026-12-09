import routeJson from '@data/vendor/exilexp/route.json'
import ruJson from '@data/poe2-route-ru.json'
import type { Fragment, RouteStep } from '@shared/plan'
import type { Poe2Act, Poe2RouteOptions } from '@shared/poe2'

/**
 * The Path of Exile 2 campaign route, from the ExileXP guide: a list of zones in play order,
 * each with the things to do there. A zone becomes a run of steps that share its `areaId`;
 * the last of them leads on to the next zone, which is what position tracking goes by.
 */

interface Note {
  type: string
  label?: string
  text: string
}

interface Task {
  id: string
  text: string
  required?: boolean
  optional?: boolean
  boss?: boolean
  rewards?: { text: string; kind?: string }[]
  note?: string
  notesAfter?: Note[]
}

interface Zone {
  id: string
  name: string
  level?: string
  tags?: string[]
  notes?: Note[]
  tasks: Task[]
}

interface Act {
  id: string
  label: string
  title: string
  zones: Zone[]
}

const DATA = routeJson as unknown as { acts: Act[]; areaIds: Record<string, string> }
/** Russian wording by the English text it stands for: a text the guide has since changed falls back to English. */
const RU = ruJson as Record<string, string>

export const DEFAULT_POE2_OPTIONS: Poe2RouteOptions = { extras: true }

/** A stretch of the route spent in one zone. */
export interface Poe2Block {
  /** The zone's own name, as the game shows it on entering. */
  zone: string
  town: boolean
  /** Index of the block's first step, and of the one just past its last. */
  start: number
  end: number
}

export interface Poe2Route {
  steps: RouteStep[]
  blocks: Poe2Block[]
  acts: Poe2Act[]
}

const ru = (text: string): string => RU[text] ?? text

const REWARD_KIND: Record<string, Extract<Fragment, { type: 'reward' }>['kind']> = {
  perm: 'perm',
  gem: 'gem',
  craft: 'craft',
  optional: 'choice',
  default: 'other'
}

/** "Clearfell Encampment (Runic Seals)" and "Kingsmarch — Hideout" are visits to a zone, not zones. */
export function zoneName(name: string): string {
  return name.replace(/\s*\(.*\)\s*$/, '').replace(/\s+—\s.*$/, '').trim()
}

/** Compares zone names the way a player would: the guide drops a leading "The" here and there. */
function zoneKey(name: string): string {
  return name.toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '')
}

/** Splits "Talk to {npc:Renly}" into text and the game terms it names. */
export function parseMarkup(text: string): Fragment[] {
  const parts: Fragment[] = []
  for (const match of text.matchAll(/\{(npc|boss|loc|item):([^}]+)\}|[^{]+|\{/g)) {
    const [token, kind, name] = match
    if (!kind) parts.push({ type: 'text', text: token })
    else if (kind === 'npc') parts.push({ type: 'npc', name })
    else if (kind === 'boss') parts.push({ type: 'kill', name })
    else if (kind === 'loc') parts.push({ type: 'area', areaId: '', name })
    else parts.push({ type: 'generic', text: name })
  }
  return parts
}

/** A note as hint lines under a step; a note of several lines becomes several hints. */
function noteLines(note: Note): Fragment[][] {
  const prefix = note.type === 'warning' ? '⚠ ' : ''
  const label = note.label ? `${ru(note.label)}: ` : ''
  return ru(note.text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, i) => parseMarkup(i === 0 ? `${prefix}${label}${line}` : line))
}

function taskStep(task: Task): Pick<RouteStep, 'parts' | 'subSteps' | 'optional'> {
  const parts = parseMarkup(ru(task.text))
  for (const reward of task.rewards ?? []) {
    parts.push({ type: 'reward', text: ru(reward.text), kind: REWARD_KIND[reward.kind ?? 'default'] ?? 'other' })
  }
  const subSteps: Fragment[][] = []
  if (task.note) subSteps.push(parseMarkup(ru(task.note)))
  for (const note of task.notesAfter ?? []) subSteps.push(...noteLines(note))
  return { parts, subSteps, ...(task.optional ? { optional: true } : {}) }
}

/** A step the player may leave out, unless it gives something that stays with the character. */
function isExtra(task: Task): boolean {
  return task.optional === true && !task.rewards?.some((reward) => reward.kind === 'perm')
}

export function buildPoe2Route(options: Poe2RouteOptions = DEFAULT_POE2_OPTIONS): Poe2Route {
  const steps: RouteStep[] = []
  const blocks: Poe2Block[] = []
  const acts: Poe2Act[] = []

  DATA.acts.forEach((act, actIndex) => {
    const number = actIndex + 1
    const numbered = /^act(\d+)$/.exec(act.id)
    acts.push({ act: number, label: numbered ? `Акт ${numbered[1]}` : 'Интерлюдии', title: ru(act.title) })

    for (const zone of act.zones) {
      const tasks = zone.tasks.filter((task) => options.extras || !isExtra(task))
      if (!tasks.length) continue
      const start = steps.length
      const areaName = zone.level ? `${zone.name} · ур. ${zone.level.replace('-', '–')}` : zone.name
      for (const task of tasks) {
        steps.push({ index: steps.length, act: number, areaId: zone.id, areaName, ...taskStep(task), arrivesAt: null })
      }
      // What to know about the zone as a whole is said once, under its first step.
      steps[start].subSteps.unshift(...(zone.notes ?? []).flatMap(noteLines))
      // The step that ended the previous zone is the one that brings the player here.
      if (start > 0) steps[start - 1].arrivesAt = zone.id
      blocks.push({ zone: zoneName(zone.name), town: zone.tags?.includes('town') === true, start, end: steps.length })
    }
  })
  return { steps, blocks, acts }
}

/** The zone of the guide an area of the game belongs to, by the game's own id of it; null when unknown. */
export function zoneOfArea(areaId: string): string | null {
  return DATA.areaIds[areaId] ?? null
}

/** How many zones ahead of the current one an entered zone may match. */
const LOOKAHEAD = 3

/**
 * Returns the new position after the player enters the zone called `zone`.
 *
 * The position moves when the zone is one of the next few the route goes to: side zones
 * left out by the player are skipped that way. A town further than the very next stop only
 * counts when it is a new one — the town the player already knows is where a portal trip to
 * sell loot leads, and that must not skip what lies in between.
 */
export function advancePoe2(route: Poe2Route, position: number, zone: string): number {
  const { blocks } = route
  const key = zoneKey(zone)
  const current = blocks.findIndex((block) => position >= block.start && position < block.end)
  if (current === -1) return position
  if (zoneKey(blocks[current].zone) === key) return position

  const knownTown = blocks.slice(0, current + 1).findLast((block) => block.town)?.zone
  for (let i = current + 1; i < blocks.length && i <= current + LOOKAHEAD; i++) {
    const block = blocks[i]
    if (zoneKey(block.zone) !== key) continue
    if (i === current + 1 || !block.town || !knownTown || zoneKey(knownTown) !== key) return block.start
    return position
  }
  return position
}

/** The zone the route expects the player to be in at `position`; null once the campaign is over. */
export function expectedZone(route: Poe2Route, position: number): string | null {
  return route.blocks.find((block) => position >= block.start && position < block.end)?.zone ?? null
}

export function sameZone(a: string, b: string): boolean {
  return zoneKey(a) === zoneKey(b)
}

import basesJson from '@data/vendor/pob2/bases.json'
import type { FilterFact, FilterStage } from '@shared/filter'
import type { Poe2Build } from '@shared/poe2'

const BASES = basesJson as Record<string, { type: string; level: number; sub?: string; buckler?: boolean }>

/**
 * The stages, by the level of the area the item drops in: the campaign ends at 64, and a
 * waystone of tier N opens an area of level 64 + N. The game applies the right one by itself.
 */
const STAGES: Pick<FilterStage, 'id' | 'title' | 'from' | 'to'>[] = [
  { id: 'poe2-acts-early', title: 'Акты 1–2', from: 1, to: 29 },
  { id: 'poe2-acts-late', title: 'Акты 3–4 и интерлюдии', from: 30, to: 64 },
  { id: 'poe2-maps-low', title: 'Вейстоуны T1–8', from: 65, to: 72 },
  { id: 'poe2-maps-mid', title: 'Вейстоуны T9–14', from: 73, to: 78 },
  { id: 'poe2-maps-high', title: 'Вейстоуны T15 и выше', from: 79, to: null }
]
const CAMPAIGN_END = 64

/** Item classes as the game's filters name them; only ones the game is known to accept. */
export const POE2_WEAPON_CLASSES = [
  'Bows',
  'Crossbows',
  'Spears',
  'Quarterstaves',
  'One Hand Maces',
  'Two Hand Maces',
  'Talismans',
  'Staves',
  'Wands',
  'Sceptres',
  'Quivers',
  'Foci',
  'Shields',
  'Bucklers'
]
export const POE2_DEFENCES = ['Armour', 'Evasion', 'Energy Shield', 'Armour/Evasion', 'Armour/Energy Shield', 'Evasion/Energy Shield']
const ARMOUR_CLASSES = ['Body Armours', 'Helmets', 'Gloves', 'Boots']
const JEWELLERY_CLASSES = ['Rings', 'Amulets', 'Belts']
const FLASK_CLASSES = ['Life Flasks', 'Mana Flasks']

/** Path of Building's item types → the game's item classes. */
const WEAPON_CLASS: Record<string, string> = {
  Bow: 'Bows',
  Crossbow: 'Crossbows',
  Spear: 'Spears',
  Staff: 'Staves',
  Wand: 'Wands',
  Sceptre: 'Sceptres',
  'One Hand Mace': 'One Hand Maces',
  'Two Hand Mace': 'Two Hand Maces',
  Talisman: 'Talismans',
  Quiver: 'Quivers',
  Focus: 'Foci',
  Shield: 'Shields'
}
const ARMOUR_TYPES = new Set(['Body Armour', 'Boots', 'Gloves', 'Helmet'])

/** What a class usually holds and wears, for when there is neither a build nor a choice. */
const CLASS_GEAR: Record<string, { weapons: string[]; defences: string[] }> = {
  Warrior: { weapons: ['One Hand Maces', 'Two Hand Maces', 'Shields'], defences: ['Armour'] },
  Mercenary: { weapons: ['Crossbows'], defences: ['Armour/Evasion', 'Armour', 'Evasion'] },
  Ranger: { weapons: ['Bows', 'Quivers'], defences: ['Evasion'] },
  Huntress: { weapons: ['Spears', 'Bucklers'], defences: ['Evasion'] },
  Monk: { weapons: ['Quarterstaves'], defences: ['Evasion/Energy Shield', 'Evasion', 'Energy Shield'] },
  Sorceress: { weapons: ['Staves', 'Wands', 'Foci'], defences: ['Energy Shield'] },
  Witch: { weapons: ['Sceptres', 'Wands', 'Staves', 'Foci'], defences: ['Energy Shield'] },
  Druid: { weapons: ['Talismans', 'Staves'], defences: ['Armour/Energy Shield', 'Armour', 'Energy Shield'] }
}

export interface Poe2FilterInput {
  build: Poe2Build | null
  /** Item classes and defence types the player picked; an empty list leaves it to the build. */
  weapons: string[]
  defences: string[]
  /**
   * Whether to name the bases of the build's uniques in the file; on unless false. The game
   * refuses a file with a name it does not know, so this can be switched off.
   */
  buildNames?: boolean
}

export interface GeneratedPoe2Filter {
  text: string
  stages: FilterStage[]
  facts: FilterFact[]
  /** What the gear rules were built for, after the player's choice and the build were weighed. */
  weapons: string[]
  defences: string[]
}

const quote = (names: string[]): string => names.map((name) => `"${name}"`).join(' ')
const safeName = (name: string): boolean => name.length > 0 && name.length < 80 && !/["\r\n]/.test(name)

function block(kind: 'Show' | 'Hide', comment: string, when: (string | null)[], look: string[] = []): string {
  const lines = [...when, ...look].filter((line): line is string => !!line)
  return [`# ${comment}`, kind, ...lines.map((line) => `    ${line}`)].join('\n')
}

function defenceConditions(defence: string): string[] {
  const has = new Set(defence.split('/'))
  return [
    `BaseArmour ${has.has('Armour') ? '> ' : ''}0`,
    `BaseEvasion ${has.has('Evasion') ? '> ' : ''}0`,
    `BaseEnergyShield ${has.has('Energy Shield') ? '> ' : ''}0`
  ]
}

interface Facts {
  weapons: string[]
  defences: string[]
  /** Where the two lists come from, for the player to read. */
  weaponsFrom: 'choice' | 'build' | 'class' | 'none'
  defencesFrom: 'choice' | 'build' | 'class' | 'none'
  uniqueBases: string[]
}

function readFacts(input: Poe2FilterInput): Facts {
  const weapons = new Set<string>()
  const defences = new Set<string>()
  const uniqueBases = new Set<string>()
  for (const item of input.build?.itemSets.flatMap((set) => set.items) ?? []) {
    const base = item.base ? BASES[item.base] : undefined
    if (!item.base || !base) continue
    if (item.rarity === 'UNIQUE') {
      if (safeName(item.base)) uniqueBases.add(item.base)
      // A unique says nothing about what rare gear the build wears.
      continue
    }
    const weapon = base.type === 'Staff' && base.sub === 'Warstaff' ? 'Quarterstaves' : base.buckler ? 'Bucklers' : WEAPON_CLASS[base.type]
    if (weapon) weapons.add(weapon)
    if (ARMOUR_TYPES.has(base.type) && base.sub && POE2_DEFENCES.includes(base.sub)) defences.add(base.sub)
  }
  const usual = input.build?.className ? CLASS_GEAR[input.build.className] : undefined
  const pick = (chosen: string[], known: string[], fromBuild: Set<string>, fromClass: string[] | undefined) => {
    const valid = chosen.filter((name) => known.includes(name))
    if (valid.length) return { list: valid, from: 'choice' as const }
    if (fromBuild.size) return { list: [...fromBuild], from: 'build' as const }
    if (fromClass?.length) return { list: fromClass, from: 'class' as const }
    return { list: [], from: 'none' as const }
  }
  const hands = pick(input.weapons, POE2_WEAPON_CLASSES, weapons, usual?.weapons)
  const worn = pick(input.defences, POE2_DEFENCES, defences, usual?.defences)
  const inOrder = (list: string[], order: string[]): string[] => order.filter((name) => list.includes(name))
  return {
    weapons: inOrder(hands.list, POE2_WEAPON_CLASSES),
    defences: inOrder(worn.list, POE2_DEFENCES),
    weaponsFrom: hands.from,
    defencesFrom: worn.from,
    uniqueBases: input.buildNames !== false ? [...uniqueBases].sort() : []
  }
}

const TOP_LOOK = [
  'SetFontSize 45',
  'SetTextColor 255 0 0 255',
  'SetBorderColor 255 0 0 255',
  'SetBackgroundColor 255 255 255 255',
  'PlayAlertSound 6 300',
  'PlayEffect Red',
  'MinimapIcon 0 Red Star'
]
const HIGH_LOOK = [
  'SetFontSize 42',
  'SetTextColor 255 255 255 255',
  'SetBorderColor 255 255 255 255',
  'SetBackgroundColor 200 90 0 255',
  'PlayAlertSound 1 300',
  'PlayEffect Yellow',
  'MinimapIcon 1 Yellow Circle'
]
const MID_LOOK = ['SetFontSize 38', 'SetBorderColor 200 160 60 255', 'SetBackgroundColor 60 45 15 240', 'MinimapIcon 2 Yellow Circle']
const BUILD_LOOK = ['SetFontSize 40', 'SetBorderColor 80 220 120 255', 'SetBackgroundColor 15 50 30 240', 'MinimapIcon 2 Green Diamond']
const BASE_LOOK = ['SetFontSize 36', 'SetBorderColor 120 170 230 255', 'SetBackgroundColor 20 35 60 230']
const QUIET_LOOK = ['SetFontSize 30']
const HIDDEN_LOOK = ['SetFontSize 18']

/** Currency every league start wants to see at once. Only names the game is known to accept. */
const TOP_CURRENCY = ['Mirror of Kalandra', 'Divine Orb', "Perfect Jeweller's Orb", 'Orb of Annulment', 'Fracturing Orb', "Hinekora's Lock"]
const HIGH_CURRENCY = ["Greater Jeweller's Orb", 'Chaos Orb', 'Exalted Orb', "Gemcutter's Prism", 'Vaal Orb', 'Orb of Chance']
const MID_CURRENCY = ['Regal Orb', 'Orb of Alchemy', "Lesser Jeweller's Orb", "Artificer's Orb", "Glassblower's Bauble"]

/** Life and mana flasks by the word in their name, with the area level from which a bigger one drops. */
const OUTGROWN_FLASKS: [string[], number][] = [
  [['Lesser', 'Medium'], 15],
  [['Greater', 'Grand'], 30],
  [['Giant', 'Colossal'], 42],
  [['Gargantuan'], 52],
  [['Transcendent'], 62]
]

/**
 * Writes the loot filter for Path of Exile 2. Nothing but normal, magic and rare gear and
 * outgrown flasks is ever hidden: currency, runes, gems, waystones, uniques and anything
 * this file does not know about fall through to the last block, which shows them.
 */
export function generatePoe2Filter(input: Poe2FilterInput): GeneratedPoe2Filter {
  const facts = readFacts(input)
  const hands = POE2_WEAPON_CLASSES
  const gear = [...hands, ...ARMOUR_CLASSES]
  const mine = facts.weapons.length ? facts.weapons : null
  const blocks: string[] = []
  const add = (...args: Parameters<typeof block>): void => void blocks.push(block(...args))

  const forMyArmour = (comment: string, when: string[], look: string[]): void => {
    if (!facts.defences.length) return add('Show', comment, [`Class == ${quote(ARMOUR_CLASSES)}`, ...when], look)
    for (const defence of facts.defences) {
      add('Show', `${comment} (${defence})`, [`Class == ${quote(ARMOUR_CLASSES)}`, ...defenceConditions(defence), ...when], look)
    }
  }
  /** Without known weapons every weapon counts as the build's: better too much than a missed upgrade. */
  const forMyWeapons = (comment: string, when: string[], look: string[]): void =>
    add('Show', comment, [`Class == ${quote(mine ?? hands)}`, ...when], look)

  // ── Always worth a look, whatever the stage ──
  if (facts.uniqueBases.length) {
    add('Show', "Uniques on the bases of the build's uniques", ['Rarity Unique', `BaseType == ${quote(facts.uniqueBases)}`], [
      ...BUILD_LOOK,
      'PlayAlertSound 3 300',
      'PlayEffect Green'
    ])
  }
  add('Show', 'Every other unique', ['Rarity Unique'], ['SetFontSize 40', 'SetBorderColor 175 96 37 255', 'MinimapIcon 2 Brown Star', 'PlayAlertSound 3 200'])
  add('Show', 'The rarest currency', ['Class == "Stackable Currency"', `BaseType == ${quote(TOP_CURRENCY)}`], TOP_LOOK)
  add('Show', 'Valuable currency', ['Class == "Stackable Currency"', `BaseType == ${quote(HIGH_CURRENCY)}`], HIGH_LOOK)
  add('Show', 'Currency for crafting on the way', ['Class == "Stackable Currency"', `BaseType == ${quote(MID_CURRENCY)}`], MID_LOOK)
  add('Show', 'Uncut gems', ['BaseType == "Uncut Skill Gem" "Uncut Spirit Gem" "Uncut Support Gem"'], [...BUILD_LOOK, 'PlayEffect Green Temp'])
  add('Show', 'Gear with two sockets or more', [`Class == ${quote(gear)}`, 'Sockets > 1', 'Rarity Normal Magic Rare'], BASE_LOOK)

  // ── Jewellery ──
  add('Show', 'Rare jewellery, always', [`Class == ${quote(JEWELLERY_CLASSES)}`, 'Rarity Rare'], BASE_LOOK)
  add('Show', 'Normal and magic jewellery through the campaign', [`Class == ${quote(JEWELLERY_CLASSES)}`, 'Rarity Normal Magic', `AreaLevel <= ${CAMPAIGN_END}`])
  add('Show', 'Jewellery to craft on: item level 82 and up', [`Class == ${quote(JEWELLERY_CLASSES)}`, 'Rarity Normal Magic', 'ItemLevel >= 82'], BASE_LOOK)
  add('Hide', 'Other normal and magic jewellery in maps', [`Class == ${quote(JEWELLERY_CLASSES)}`, 'Rarity Normal Magic'], HIDDEN_LOOK)

  // ── Flasks ──
  add('Show', "Flasks with quality: Glassblower's Baubles from salvaging", [`Class == ${quote(FLASK_CLASSES)}`, 'Quality >= 1'], QUIET_LOOK)
  for (const [words, level] of OUTGROWN_FLASKS) {
    add('Hide', `Flasks outgrown by area level ${level}: ${words.join(', ')}`, [`Class == ${quote(FLASK_CLASSES)}`, `BaseType ${quote(words)}`, `AreaLevel >= ${level}`, 'Rarity Normal Magic'], HIDDEN_LOOK)
  }

  // ── What salvages into crafting currency, through the campaign ──
  add('Show', 'Quality on normal and magic gear: salvage it', [`Class == ${quote(gear)}`, 'Quality >= 1', 'Rarity Normal Magic', `AreaLevel <= ${CAMPAIGN_END}`], QUIET_LOOK)
  add('Show', "A socket on normal and magic gear: salvage it for an Artificer's Shard", [`Class == ${quote(gear)}`, 'Sockets > 0', 'Rarity Normal Magic', `AreaLevel <= ${CAMPAIGN_END}`], QUIET_LOOK)

  // ── Rare gear ──
  forMyWeapons("Rare weapons of the build's classes", ['Rarity Rare'], BUILD_LOOK)
  forMyArmour("Rare armour of the build's kind", ['Rarity Rare'], BUILD_LOOK)
  add('Show', 'Every other rare through the campaign and the first waystones', [`Class == ${quote(gear)}`, 'Rarity Rare', 'AreaLevel <= 72'])

  // ── Magic and normal gear ──
  add('Show', 'Every magic item in acts 1 and 2', [`Class == ${quote(gear)}`, 'Rarity Magic', 'AreaLevel <= 29'])
  forMyWeapons("Magic weapons of the build's classes for the rest of the campaign", ['Rarity Magic', `AreaLevel <= ${CAMPAIGN_END}`], [])
  forMyArmour("Magic armour of the build's kind for the rest of the campaign", ['Rarity Magic', `AreaLevel <= ${CAMPAIGN_END}`], [])
  add('Show', 'Every normal item in act 1', [`Class == ${quote(gear)}`, 'Rarity Normal', 'AreaLevel <= 15'])
  forMyWeapons("Normal weapons of the build's classes in act 2", ['Rarity Normal', 'AreaLevel <= 29'], [])
  forMyWeapons("Bases to craft on: the build's weapons, item level 82 and up", ['Rarity Normal Magic', 'ItemLevel >= 82', 'AreaLevel >= 79'], BASE_LOOK)
  forMyArmour("Bases to craft on: the build's armour, item level 82 and up", ['Rarity Normal Magic', 'ItemLevel >= 82', 'AreaLevel >= 79'], BASE_LOOK)

  add('Hide', 'The rest of normal, magic and rare weapons and armour', [`Class == ${quote(gear)}`, 'Rarity Normal Magic Rare'], HIDDEN_LOOK)

  // ── Everything else is shown ──
  add('Show', 'Currency: a little bigger than the default', ['Class == "Stackable Currency"'], ['SetFontSize 36', 'SetBorderColor 170 158 130 200'])
  add('Show', 'Waystones of tier 15 and up', ['Class == "Waystones"', 'WaystoneTier >= 15'], MID_LOOK)
  add('Show', 'Runes, gems, jewels, charms, waystones, tablets and whatever this file does not know', [])

  const header = [
    '# PoE Progression: a loot filter for Path of Exile 2, made for your build.',
    '# The file is rewritten by the app: edits made by hand will be lost.',
    '# Stages follow the area level, so there is nothing to switch as you progress:',
    ...STAGES.map((stage) => `#   ${stage.id}: area level ${stage.from}${stage.to === null ? '+' : `-${stage.to}`}`),
    `# Build: ${facts.weapons.join(', ') || 'weapons unknown'}; ${facts.defences.join(', ') || 'armour unknown'}.`
  ].join('\n')

  return {
    text: `${header}\n\n${blocks.join('\n\n')}\n`,
    stages: describeStages(facts),
    facts: describeFacts(facts),
    weapons: facts.weapons,
    defences: facts.defences
  }
}

const FROM: Record<Facts['weaponsFrom'], string> = {
  choice: 'выбрано вручную',
  build: 'из предметов билда',
  class: 'обычное для класса билда',
  none: ''
}

function describeFacts(facts: Facts): FilterFact[] {
  return [
    {
      label: 'Оружие и вторая рука',
      value: facts.weapons.length ? `${facts.weapons.join(', ')} — ${FROM[facts.weaponsFrom]}` : 'не знаю — подсвечиваю любое; выбери слева или импортируй билд'
    },
    {
      label: 'Броня',
      value: facts.defences.length ? `${facts.defences.join(', ')} — ${FROM[facts.defencesFrom]}` : 'не знаю — подсвечиваю любую; выбери слева или импортируй билд'
    },
    { label: 'Базы уников билда', value: String(facts.uniqueBases.length) }
  ]
}

function describeStages(facts: Facts): FilterStage[] {
  const mine = facts.weapons.length || facts.defences.length ? 'под билд' : 'любые'
  const text: Record<string, { shows: string[]; hides: string[] }> = {
    'poe2-acts-early': {
      shows: [
        'все редкие и все синие вещи; подходящие билду редкие подсвечены',
        'белые вещи в 1 акте, во 2 акте — только оружие под билд',
        'белые и синие вещи с качеством или гнездом — на разбор',
        'вся бижутерия; фласки, кроме переросших'
      ],
      hides: ['белые вещи без качества и гнёзд после 1 акта', 'фласки Lesser и Medium с 15-го уровня зоны']
    },
    'poe2-acts-late': {
      shows: [
        'все редкие вещи; подходящие билду подсвечены',
        `синие вещи ${mine}`,
        'белые и синие вещи с качеством или гнездом — на разбор',
        'вся бижутерия; фласки, кроме переросших'
      ],
      hides: ['белые вещи без качества и гнёзд', 'синие вещи не под билд', 'фласки меньше тех, что уже падают']
    },
    'poe2-maps-low': {
      shows: ['все редкие вещи; подходящие билду подсвечены', 'редкая бижутерия; белая и синяя — с уровнем предмета 82+', 'вещи с двумя гнёздами и больше'],
      hides: ['белые и синие вещи', 'белая и синяя бижутерия ниже 82-го уровня предмета', 'фласки без качества меньше Ultimate']
    },
    'poe2-maps-mid': {
      shows: [`редкие вещи ${mine}`, 'редкая бижутерия; белая и синяя — с уровнем предмета 82+', 'вещи с двумя гнёздами и больше'],
      hides: ['редкие вещи не под билд', 'белые и синие вещи', 'фласки без качества меньше Ultimate']
    },
    'poe2-maps-high': {
      shows: [
        `редкие вещи ${mine}`,
        `белые и синие базы ${mine} с уровнем предмета 82+ — под крафт`,
        'редкая бижутерия; белая и синяя — с уровнем предмета 82+',
        'вейстоуны T15+ подсвечены'
      ],
      hides: ['редкие вещи не под билд', 'прочие белые и синие вещи', 'фласки без качества меньше Ultimate']
    }
  }
  return STAGES.map((stage) => ({ ...stage, ...text[stage.id] }))
}

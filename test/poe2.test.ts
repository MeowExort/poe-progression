import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { PobError } from '../src/core/pob/parse'
import { generatePoe2Filter, POE2_DEFENCES, POE2_WEAPON_CLASSES } from '../src/core/poe2/filter'
import { parsePob2Code, parsePob2Xml } from '../src/core/poe2/pob'
import { advancePoe2, buildPoe2Route, expectedZone, parseMarkup, zoneName, zoneOfArea } from '../src/core/poe2/route'
import { FilterWriter } from '../src/main/filter'
import { Poe2PlanStore } from '../src/main/poe2-plan'
import type { Poe2PlanView } from '../src/shared/poe2'

const full = buildPoe2Route({ extras: true })
const bare = buildPoe2Route({ extras: false })
/** Index of the first step of the n-th visit (from 0) to a zone. */
const at = (route: typeof full, zone: string, visit = 0): number => route.blocks.filter((block) => block.zone === zone)[visit].start

describe('buildPoe2Route', () => {
  it('lays the acts out in order, the interludes last', () => {
    expect(full.acts.map((act) => act.label)).toEqual(['Акт 1', 'Акт 2', 'Акт 3', 'Акт 4', 'Интерлюдии'])
    expect(full.steps[0]).toMatchObject({ index: 0, act: 1, areaId: 'riverbank', areaName: 'Riverbank · ур. 1' })
    expect(full.steps.map((step) => step.index)).toEqual(full.steps.map((_, i) => i))
    expect(full.steps.at(-1)?.act).toBe(5)
  })

  it('gives every visit to a zone an id of its own', () => {
    const ids = full.blocks.map((block) => full.steps[block.start].areaId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('ends each zone with the step that leads to the next one', () => {
    for (const [i, block] of full.blocks.entries()) {
      const inside = full.steps.slice(block.start, block.end)
      expect(inside.slice(0, -1).every((step) => step.arrivesAt === null)).toBe(true)
      const next = full.blocks[i + 1]
      expect(inside.at(-1)?.arrivesAt ?? null).toBe(next ? full.steps[next.start].areaId : null)
    }
  })

  it('words the steps in Russian and keeps the names of the game as they are', () => {
    expect(full.steps[at(full, 'Clearfell')].parts).toEqual([
      { type: 'text', text: 'Убей ' },
      { type: 'kill', name: 'Beira of the Rotten Pack' },
      { type: 'text', text: ' (на севере)' },
      { type: 'reward', text: '+10% сопротивления холоду', kind: 'perm' }
    ])
  })

  it('has a Russian wording for every text of the guide', () => {
    const latin = (parts: (typeof full.steps)[number]['parts']): string =>
      parts.map((part) => (part.type === 'text' ? part.text : '')).join('')
    const untranslated = full.steps.filter((step) => /[A-Za-z]{4,} [a-z]{3,} [a-z]{3,}/.test(latin(step.parts)))
    expect(untranslated.map((step) => latin(step.parts))).toEqual([])
  })

  it('puts what to know about a zone under its first step, and notes under their own', () => {
    const cemetery = full.steps[at(full, 'Cemetery of the Eternals')]
    expect(cemetery.subSteps[0][0]).toMatchObject({ type: 'text', text: expect.stringContaining('Сначала Draven') })
    // A note of several lines becomes several hints.
    const servi = full.steps.find((step) => step.subSteps.some((sub) => sub[0]?.type === 'text' && sub[0].text.startsWith('⚠ НАВСЕГДА')))
    expect(servi?.subSteps.length).toBeGreaterThanOrEqual(4)
  })

  it('leaves out side steps on request, but never one with a permanent bonus', () => {
    expect(bare.steps.length).toBeLessThan(full.steps.length)
    expect(bare.steps.some((step) => step.optional && !step.parts.some((part) => part.type === 'reward' && part.kind === 'perm'))).toBe(false)
    const permanent = (route: typeof full): number =>
      route.steps.filter((step) => step.parts.some((part) => part.type === 'reward' && part.kind === 'perm')).length
    expect(permanent(bare)).toBe(permanent(full))
    expect(full.steps.some((step) => step.optional)).toBe(true)
  })

  it('reads the markup of the guide', () => {
    expect(parseMarkup('{loc:Mud Burrow} → {boss:The Devourer}, {item:Rope} {npc:Una}')).toEqual([
      { type: 'area', areaId: '', name: 'Mud Burrow' },
      { type: 'text', text: ' → ' },
      { type: 'kill', name: 'The Devourer' },
      { type: 'text', text: ', ' },
      { type: 'generic', text: 'Rope' },
      { type: 'text', text: ' ' },
      { type: 'npc', name: 'Una' }
    ])
    expect(zoneName('Clearfell Encampment (Runic Seals)')).toBe('Clearfell Encampment')
    expect(zoneName('Kingsmarch — Hideout')).toBe('Kingsmarch')
  })
})

describe('advancePoe2', () => {
  it('moves to the next zone when the player enters it, and stays put on re-entering', () => {
    expect(advancePoe2(full, 0, 'Riverbank')).toBe(0)
    expect(advancePoe2(full, 0, 'Clearfell Encampment')).toBe(at(full, 'Clearfell Encampment'))
    expect(advancePoe2(full, 2, 'Clearfell Encampment')).toBe(at(full, 'Clearfell Encampment'))
  })

  it('knows the areas of the game by their ids, side areas by the zone they branch off', () => {
    expect(zoneOfArea('G1_2')).toBe('Clearfell')
    expect(zoneOfArea('G1_3')).toBe('Clearfell')
    expect(zoneOfArea('G1_town')).toBe('Clearfell Encampment')
    expect(zoneOfArea('MapWhatever')).toBeNull()
  })

  it('skips a zone the player left out', () => {
    // From The Grelwood straight to Grim Tangle, past The Red Vale and the town visit after it.
    expect(advancePoe2(full, at(full, 'The Grelwood'), 'Grim Tangle')).toBe(at(full, 'Grim Tangle'))
  })

  it('does not take a portal trip to the known town for progress', () => {
    const grelwood = at(full, 'The Grelwood')
    // The town comes back two zones later in the route: selling loot now must not jump there.
    expect(advancePoe2(full, grelwood, 'Clearfell Encampment')).toBe(grelwood)
    // Once the town is the very next stop, entering it is the route going on.
    const redVale = at(full, 'The Red Vale')
    expect(advancePoe2(full, redVale, 'Clearfell Encampment')).toBe(at(full, 'Clearfell Encampment', 1))
  })

  it('takes a new town for progress even past a stop that is not a place to enter', () => {
    const ngakanu = at(full, 'Ngakanu')
    expect(advancePoe2(full, ngakanu, 'Holten')).toBe(at(full, 'Holten'))
  })

  it('ignores zones far ahead, zones behind and names it does not know', () => {
    expect(advancePoe2(full, 0, 'Ogham Manor')).toBe(0)
    expect(advancePoe2(full, at(full, 'Ogham Manor'), 'Clearfell')).toBe(at(full, 'Ogham Manor'))
    expect(advancePoe2(full, 0, 'Felled Hideout')).toBe(0)
    expect(advancePoe2(full, full.steps.length, 'Clearfell')).toBe(full.steps.length)
  })

  it('matches a zone whether or not the name carries "The"', () => {
    expect(advancePoe2(full, at(full, 'Ogham Village'), 'The Manor Ramparts')).toBe(at(full, 'Manor Ramparts'))
    expect(expectedZone(full, at(full, 'Manor Ramparts'))).toBe('Manor Ramparts')
  })
})

const BUILD_XML = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
  <Build level="72" className="Monk" ascendClassName="Invoker" targetVersion="0_1"/>
  <Tree activeSpec="1"><Spec title="Maps" nodes="1,2,3,4,5"/><Spec title="Acts" nodes="1,2"/></Tree>
  <Skills activeSkillSet="1">
    <SkillSet id="1" title="^7Endgame">
      <Skill enabled="true" label="" slot="">
        <Gem nameSpec="Ice Nova" gemId="Metadata/Items/Gems/SkillGemIceNova" level="17" enabled="true"/>
        <Gem nameSpec="Unknown Support" gemId="Metadata/Items/Gems/SupportGemNoSuchThing" level="1" enabled="true"/>
      </Skill>
      <Skill enabled="true" label="Leap">
        <Gem nameSpec="Leap Slam" level="9" enabled="true"/>
        <Gem nameSpec="Off" gemId="x" level="1" enabled="false"/>
      </Skill>
      <Skill enabled="false"><Gem nameSpec="Spark" level="1" enabled="true"/></Skill>
    </SkillSet>
  </Skills>
  <Items activeItemSet="1">
    <Item id="1">
Rarity: RARE
Storm Pole
Gothic Quarterstaff
Item Level: 80
Sockets: S S
Implicits: 0
Adds 10 to 20 Cold Damage
    </Item>
    <Item id="2">
Rarity: RARE
Dusk Shell
Rusted Cuirass
Implicits: 0
+50 to maximum Life
    </Item>
    <Item id="3">
Rarity: UNIQUE
Some Unique
Fur Plate
Implicits: 0
    </Item>
    <ItemSet id="1" title="Default">
      <Slot name="Weapon 1" itemId="1"/><Slot name="Body Armour" itemId="2"/><Slot name="Helmet" itemId="3"/>
    </ItemSet>
  </Items>
  <Notes>^7Play well.</Notes>
</PathOfBuilding2>`
const encode = (xml: string): string => deflateSync(Buffer.from(xml)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_')

describe('parsePob2Xml', () => {
  const build = parsePob2Xml(BUILD_XML)

  it('reads the class, the level and the size of the largest tree', () => {
    expect(build).toMatchObject({ className: 'Monk', ascendancy: 'Invoker', level: 72, passives: 5, notes: 'Play well.' })
  })

  it('reads each skill with its supports, finding a gem by name when its id is not known', () => {
    expect(build.skillSets).toHaveLength(1)
    expect(build.skillSets[0].title).toBe('Endgame')
    expect(build.skillSets[0].groups.map((group) => group.label)).toEqual(['Ice Nova', 'Leap'])
    expect(build.skillSets[0].groups[0].gems).toEqual([
      { id: 'Metadata/Items/Gems/SkillGemIceNova', name: 'Ice Nova', baseName: null, level: 17, attribute: 'intelligence', support: false },
      { id: null, name: 'Unknown Support', baseName: null, level: 1, attribute: 'none', support: true }
    ])
    expect(build.skillSets[0].groups[1].gems).toMatchObject([{ id: 'Metadata/Items/Gems/SkillGemLeapSlam', attribute: 'strength' }])
  })

  it('reads the items worn', () => {
    expect(build.itemSets[0].items.map((item) => [item.slot, item.rarity, item.name, item.base])).toEqual([
      ['Weapon 1', 'RARE', 'Storm Pole', 'Gothic Quarterstaff'],
      ['Body Armour', 'RARE', 'Dusk Shell', 'Rusted Cuirass'],
      ['Helmet', 'UNIQUE', 'Some Unique', 'Fur Plate']
    ])
  })

  it('reads the code a build is shared as, and tells a build of the other game apart', () => {
    expect(parsePob2Code(encode(BUILD_XML)).className).toBe('Monk')
    const first = '<PathOfBuilding><Build className="Witch"/></PathOfBuilding>'
    expect(() => parsePob2Xml(first)).toThrow(PobError)
    expect(() => parsePob2Xml(first)).toThrow(/первой Path of Exile/)
    expect(() => parsePob2Xml('<Nothing/>')).toThrow(/нет билда/)
  })
})

describe('generatePoe2Filter', () => {
  const build = parsePob2Xml(BUILD_XML)
  /** The conditions of the block whose comment starts with the given text. */
  const blockOf = (text: string, comment: string): string => text.split('\n\n').find((block) => block.startsWith(`# ${comment}`)) ?? ''

  it('builds the gear rules from what the build wears', () => {
    const made = generatePoe2Filter({ build, weapons: [], defences: [] })
    expect(made.weapons).toEqual(['Quarterstaves'])
    expect(made.defences).toEqual(['Armour'])
    expect(blockOf(made.text, "Rare weapons of the build's classes")).toContain('Class == "Quarterstaves"')
    expect(blockOf(made.text, "Rare armour of the build's kind (Armour)")).toContain('BaseArmour > 0\n    BaseEvasion 0\n    BaseEnergyShield 0')
    expect(blockOf(made.text, "Uniques on the bases of the build's uniques")).toContain('BaseType == "Fur Plate"')
    expect(made.facts[0].value).toContain('из предметов билда')
  })

  it("lets the player's choice win over the build, dropping names it does not know", () => {
    const made = generatePoe2Filter({ build, weapons: ['Bows', 'Quivers', 'Lasers'], defences: ['Evasion'] })
    expect(made.weapons).toEqual(['Bows', 'Quivers'])
    expect(made.defences).toEqual(['Evasion'])
    expect(made.facts[0].value).toContain('выбрано вручную')
  })

  it('falls back to what the class usually uses, and to everything when nothing is known', () => {
    const classOnly = generatePoe2Filter({ build: { ...build, itemSets: [] }, weapons: [], defences: [] })
    expect(classOnly.weapons).toEqual(['Quarterstaves'])
    expect(classOnly.defences).toEqual(['Evasion', 'Energy Shield', 'Evasion/Energy Shield'])
    const nothing = generatePoe2Filter({ build: null, weapons: [], defences: [] })
    expect(nothing.weapons).toEqual([])
    expect(blockOf(nothing.text, "Rare weapons of the build's classes")).toContain(POE2_WEAPON_CLASSES.map((name) => `"${name}"`).join(' '))
    expect(blockOf(nothing.text, "Rare armour of the build's kind")).not.toContain('BaseArmour')
  })

  it('leaves the names of the build out when asked', () => {
    expect(generatePoe2Filter({ build, weapons: [], defences: [], buildNames: false }).text).not.toContain('Fur Plate')
  })

  it('hides nothing but gear and outgrown flasks, and shows whatever it does not know', () => {
    const { text, stages } = generatePoe2Filter({ build, weapons: [], defences: [] })
    const hidden = text.split('\n\n').filter((block) => block.split('\n')[1] === 'Hide')
    expect(hidden.length).toBeGreaterThan(0)
    for (const block of hidden) {
      expect(block).toMatch(/Rarity Normal Magic( Rare)?\n/)
      expect(block).toMatch(/Class == /)
      expect(block).not.toMatch(/Currency|Gems|Waystones|Jewels"/)
    }
    const last = text.trimEnd().split('\n\n').at(-1) ?? ''
    expect(last.split('\n').slice(1)).toEqual(['Show'])
    expect(stages.map((stage) => [stage.from, stage.to])).toEqual([[1, 29], [30, 64], [65, 72], [73, 78], [79, null]])
    for (const stage of stages) expect(stage.shows.length && stage.hides.length).toBeTruthy()
  })

  it('writes only conditions the game is known to accept', () => {
    const { text } = generatePoe2Filter({ build, weapons: [], defences: POE2_DEFENCES })
    const known = /^(Class ==|BaseType( ==)?|Rarity|AreaLevel|ItemLevel|Quality|Sockets|WaystoneTier|BaseArmour|BaseEvasion|BaseEnergyShield|SetFontSize|SetTextColor|SetBorderColor|SetBackgroundColor|PlayAlertSound|PlayEffect|MinimapIcon) /
    for (const line of text.split('\n')) {
      if (!line.startsWith('    ')) continue
      expect(line.trim()).toMatch(known)
    }
    expect(text).not.toMatch(/LinkedSockets|SocketGroup|DropLevel|HasInfluence/)
  })
})

describe('FilterWriter for Path of Exile 2', () => {
  it('writes its own file from the build and the choice, and remembers the choice', () => {
    const root = mkdtempSync(join(tmpdir(), 'poe2-filter-'))
    const make = () => new FilterWriter({ file: join(root, 'filter-poe2.json'), defaultDir: root, poe2: () => null })
    const writer = make()
    writer.setOptions({ enabled: true, weapons: ['Spears', 'Nonsense'], defences: ['Evasion'] })
    const text = readFileSync(join(root, 'PoE Progression.filter'), 'utf8')
    expect(text).toContain('Path of Exile 2')
    expect(text).toContain('Class == "Spears"')
    expect(make().view()).toMatchObject({
      game: 'poe2',
      command: '',
      choice: { weapons: ['Spears'], defences: ['Evasion'] },
      facts: [{ label: 'Оружие и вторая рука' }, { label: 'Броня' }, { label: 'Базы уников билда' }]
    })
  })
})

describe('Poe2PlanStore', () => {
  function setup() {
    const file = join(mkdtempSync(join(tmpdir(), 'poe2-plan-')), 'plan-poe2.json')
    const views: Poe2PlanView[] = []
    return { file, views, make: () => new Poe2PlanStore(file, (view) => views.push(view)) }
  }

  it('follows the game log by area ids and keeps the position between launches', () => {
    const { make } = setup()
    const store = make()
    store.enterArea('G1_1')
    expect(store.view().position).toBe(0)
    store.enterArea('G1_town')
    store.enterArea('G1_2')
    expect(store.view().position).toBe(at(full, 'Clearfell'))
    // A side area of the zone is the zone.
    store.enterArea('G1_3')
    expect(store.view().position).toBe(at(full, 'Clearfell'))
    expect(make().view().position).toBe(at(full, 'Clearfell'))
  })

  it('goes by the name only for an area whose id it does not know', () => {
    const store = setup().make()
    store.enterArea('G1_1')
    store.enterNamed('Clearfell Encampment')
    expect(store.view().position).toBe(0)
    store.enterArea('SomethingNew')
    store.enterNamed('Clearfell Encampment')
    expect(store.view().position).toBe(at(full, 'Clearfell Encampment'))
  })

  it('says where the route waits when the player is somewhere else on it', () => {
    const store = setup().make()
    store.enterArea('G1_1')
    expect(store.view().awaitedIn).toBeNull()
    store.enterArea('G1_15')
    expect(store.view()).toMatchObject({ position: 0, awaitedIn: 'Riverbank' })
    // A hideout says nothing about the route.
    store.enterArea('HideoutFelled')
    expect(store.view().awaitedIn).toBe('Riverbank')
  })

  it('stays in the same zone when side steps are switched off', () => {
    const store = setup().make()
    store.setPosition(at(full, 'Keth') + 1)
    store.setOptions({ extras: false })
    expect(store.view().steps.length).toBe(bare.steps.length)
    expect(store.view().position).toBe(at(bare, 'Keth'))
    store.setPosition(bare.steps.length)
    store.setOptions({ extras: true })
    expect(store.view().position).toBe(full.steps.length)
  })

  it('moves by whole zones', () => {
    const store = setup().make()
    store.moveGroup(2)
    expect(store.view().position).toBe(full.blocks[2].start)
    store.moveGroup(-1)
    expect(store.view().position).toBe(full.blocks[1].start)
  })

  it('imports a build, keeps it between launches and refuses what is not one', () => {
    const { make } = setup()
    const store = make()
    expect(store.importPob('not a code!')).toMatch(/не похоже/)
    expect(store.importPob(encode(BUILD_XML))).toBeNull()
    expect(store.view().build?.className).toBe('Monk')
    expect(make().build?.ascendancy).toBe('Invoker')
    store.clearPob()
    expect(make().build).toBeNull()
  })
})

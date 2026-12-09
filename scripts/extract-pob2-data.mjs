// Builds data/vendor/pob2/{bases,gems,classes}.json from a Path of Building (PoE 2) checkout.
// Usage: node scripts/extract-pob2-data.mjs <path to PathOfBuilding-PoE2 repository> [tree version, e.g. 0_5]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.argv[2]
if (!root) {
  console.error('usage: node scripts/extract-pob2-data.mjs <PathOfBuilding-PoE2 checkout> [tree version]')
  process.exit(1)
}

const out = new URL('../data/vendor/pob2/', import.meta.url)

// Base item types by name: their kind, the defences an armour piece has and the level they need.
const bases = {}
const basesDir = join(root, 'src/Data/Bases')
for (const file of readdirSync(basesDir).filter((name) => name.endsWith('.lua')).sort()) {
  const source = readFileSync(join(basesDir, file), 'utf8')
  for (const [, body] of source.matchAll(/itemBases\["[^"]+"\] = \{([\s\S]*?)\n\}/g)) {
    const name = /\bname = "([^"]+)"/.exec(body)?.[1]
    const type = /\btype = "([^"]+)"/.exec(body)?.[1]
    // Several entries can share a name: the first is the one that drops.
    if (!name || !type || bases[name]) continue
    const sub = /\bsubType = "([^"]+)"/.exec(body)?.[1]
    const level = /\breq = \{[^}]*\blevel = (\d+)/.exec(body)?.[1]
    const tags = /\btags = \{([^}]*)\}/.exec(body)?.[1] ?? ''
    bases[name] = {
      type,
      level: level ? +level : 1,
      ...(sub ? { sub } : {}),
      ...(/\bbuckler = true/.test(tags) ? { buckler: true } : {})
    }
  }
}

// Gems by the game's id of them: name, colour and whether they are supports.
const gems = {}
const gemSource = readFileSync(join(root, 'src/Data/Gems.lua'), 'utf8')
for (const [, id, body] of gemSource.matchAll(/\n\t\["([^"]+)"\] = \{([\s\S]*?)\n\t\},/g)) {
  const name = /\bname = "([^"]+)"/.exec(body)?.[1]
  if (!name) continue
  const type = /\bgemType = "([^"]+)"/.exec(body)?.[1] ?? ''
  const tags = /\btags = \{([\s\S]*?)\}/.exec(body)?.[1] ?? ''
  const attribute = ['strength', 'dexterity', 'intelligence'].find((name) => new RegExp(`\\b${name} = true`).test(tags)) ?? 'none'
  const tier = /\bTier = (\d+)/.exec(body)?.[1]
  gems[id] = { name, attribute, support: type === 'Support', type, ...(tier ? { tier: +tier } : {}) }
}

// Classes and their ascendancies, from the passive tree.
const version =
  process.argv[3] ??
  readdirSync(join(root, 'src/TreeData'))
    .filter((name) => /^\d+_\d+$/.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .at(-1)
const tree = JSON.parse(readFileSync(join(root, 'src/TreeData', version, 'tree.json'), 'utf8'))
const classes = {}
for (const entry of tree.classes) classes[entry.name] = (entry.ascendancies ?? []).map((ascendancy) => ascendancy.name)

const write = (name, value) => writeFileSync(new URL(name, out), JSON.stringify(value, null, 1) + '\n')
write('bases.json', bases)
write('gems.json', gems)
write('classes.json', classes)
console.log(`${Object.keys(bases).length} bases, ${Object.keys(gems).length} gems, ${Object.keys(classes).length} classes (tree ${version})`)

// Builds data/vendor/exilexp/route.json from an ExileXP checkout.
// Usage: node scripts/extract-exilexp-route.mjs <path to ExileXP repository>
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = process.argv[2]
if (!root) {
  console.error('usage: node scripts/extract-exilexp-route.mjs <ExileXP checkout>')
  process.exit(1)
}

/** The acts in play order; the interludes follow act 4. */
const FILES = ['act1', 'act2', 'act3', 'act4', 'interludes']

// The acts are TypeScript modules holding one object literal each. Node loads TypeScript by
// dropping the types, which is all these need; a copy outside the checkout keeps it from
// resolving anything else there.
const scratch = mkdtempSync(join(tmpdir(), 'exilexp-'))
const acts = []
try {
  for (const name of FILES) {
    const source = readFileSync(join(root, 'src/data/acts', `${name}.ts`), 'utf8')
    const file = join(scratch, `${name}.mts`)
    writeFileSync(file, source.replace(/^import type .*$/gm, ''))
    acts.push((await import(pathToFileURL(file).href)).default)
  }
} finally {
  rmSync(scratch, { recursive: true, force: true })
}

// The game's own area ids, by the zone of the guide each belongs to: a side area is listed
// under the zone it branches off, so stepping into it does not move the route.
const tail = readFileSync(join(root, 'electron/clientLogTail.ts'), 'utf8')
const table = /INTERNAL_TO_DISPLAY[^=]*=\s*\{([\s\S]*?)\n\};/.exec(tail)?.[1] ?? ''
const areaIds = {}
for (const [, id, zone] of table.matchAll(/^\s*([A-Za-z0-9_]+):\s*"([^"]+)"/gm)) areaIds[id] = zone

const zones = acts.reduce((sum, act) => sum + act.zones.length, 0)
const tasks = acts.reduce((sum, act) => sum + act.zones.reduce((n, zone) => n + zone.tasks.length, 0), 0)
if (!zones || !Object.keys(areaIds).length) {
  console.error('nothing found: has the layout of the repository changed?')
  process.exit(1)
}

const out = new URL('../data/vendor/exilexp/route.json', import.meta.url)
writeFileSync(out, JSON.stringify({ acts, areaIds }, null, 1) + '\n')
console.log(`${acts.length} acts, ${zones} zones, ${tasks} tasks, ${Object.keys(areaIds).length} area ids`)

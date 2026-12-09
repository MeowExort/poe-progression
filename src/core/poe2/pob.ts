import classesJson from '@data/vendor/pob2/classes.json'
import gemsJson from '@data/vendor/pob2/gems.json'
import { cleanText, decodePobCode, nonEmpty, parseItems, parsePobRoot, parseSkills, PobError, str, text, list, type Node } from '@core/pob/parse'
import type { GemAttribute, PobGem } from '@shared/plan'
import type { Poe2Build } from '@shared/poe2'

interface GemData {
  name: string
  attribute: GemAttribute
  support: boolean
  type: string
  tier?: number
}

export const POE2_GEMS = gemsJson as Record<string, GemData>
/** Class → its ascendancies. */
export const POE2_CLASSES = classesJson as Record<string, string[]>

const GEMS_BY_NAME = new Map(Object.entries(POE2_GEMS).map(([id, gem]) => [gem.name.toLowerCase(), id]))

function parseGem(gem: Node): PobGem {
  const name = cleanText(str(gem.nameSpec) || str(gem.skillId) || '?').trim()
  const rawId = str(gem.gemId)
  // An export from an older version may carry an id the data has since renamed: the name still finds it.
  const id = rawId && POE2_GEMS[rawId] ? rawId : (GEMS_BY_NAME.get(name.toLowerCase()) ?? null)
  const data = id ? POE2_GEMS[id] : undefined
  const level = Number.parseInt(str(gem.level) ?? '', 10)
  return {
    id,
    name: data?.name ?? name,
    baseName: null,
    level: Number.isFinite(level) ? level : 1,
    attribute: data?.attribute ?? 'none',
    support: data?.support ?? /SupportGem/i.test(rawId ?? '')
  }
}

/** Reads a Path of Building export code of a Path of Exile 2 build. */
export function parsePob2Code(code: string): Poe2Build {
  return parsePob2Xml(decodePobCode(code))
}

export function parsePob2Xml(xml: string): Poe2Build {
  const root = parsePobRoot(xml, 'PathOfBuilding2')
  if (!root) {
    throw new PobError(
      parsePobRoot(xml, 'PathOfBuilding')
        ? 'Это билд для первой Path of Exile, а приложение сейчас следит за Path of Exile 2. Нужен код из Path of Building для PoE 2.'
        : 'Внутри кода нет билда Path of Building.'
    )
  }
  const build = (root.Build ?? {}) as Node
  const className = str(build.className)
  const level = Number.parseInt(str(build.level) ?? '', 10)
  const specs = list((root.Tree as Node | undefined)?.Spec)
  const passives = Math.max(0, ...specs.map((spec) => (str(spec.nodes) ?? '').split(',').filter(Boolean).length))

  return {
    className: className && POE2_CLASSES[className] ? className : null,
    ascendancy: nonEmpty(str(build.ascendClassName), 'None'),
    level: Number.isFinite(level) ? level : null,
    skillSets: parseSkills((root.Skills ?? {}) as Node, parseGem),
    itemSets: parseItems((root.Items ?? {}) as Node),
    passives,
    notes: cleanText(text(root.Notes)).trim()
  }
}

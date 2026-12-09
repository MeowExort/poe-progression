# ExileXP data

Derived from https://github.com/andreins/ExileXP (MIT, see `LICENSE`) by
`scripts/extract-exilexp-route.mjs`. The guide itself follows Domistae's Path of Exile 2
levelling guide (https://domistae.github.io/poe2-leveling/).

- Commit: `ddb8255e463263ebd74c5412fce1bf71afece1a1` (2026-05-29, game patch 0.5)
- `route.json`
  - `acts` — the campaign route, acts 1–4 and the interludes, unmodified: zones in play order,
    each with its tasks, their rewards and notes (`src/data/acts/*.ts`).
  - `areaIds` — the game's own area ids by the zone of the guide they belong to
    (`INTERNAL_TO_DISPLAY` in `electron/clientLogTail.ts`). The interludes have none: those
    zones are recognised by their English names.

The Russian wording of the route is not part of this data: it lives in `data/poe2-route-ru.json`,
keyed by the English text. A text the guide has changed since falls back to English until it
is translated again.

To refresh: check out the repository and run
`node scripts/extract-exilexp-route.mjs <path to checkout>`, then run the tests — one of them
lists the texts that have no Russian wording yet.

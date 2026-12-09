# Path of Building (PoE 2) data

Derived from https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2 (MIT licence, see
`LICENSE`; the item data itself is © Grinding Gear Games) by `scripts/extract-pob2-data.mjs`.

- Commit: `13d38d21ef6b3d1dbfebf1d1de602b4059b0124c` (2026-12-09, Path of Building 0.24.0, game patch 0.5)
- `bases.json` — base item types by name: their kind, the level they need, for armour which
  defences the base has, and whether a shield is a buckler (`src/Data/Bases`).
- `gems.json` — gems by the game's id: name, colour, whether it is a support, its type and
  tier (`src/Data/Gems.lua`).
- `classes.json` — the classes with their ascendancies (`src/TreeData/<version>/tree.json`).

To refresh after a patch: check out the repository and run
`node scripts/extract-pob2-data.mjs <path to checkout>`.

# The handmade Manhattan

`draw.py` is the drawing: coast, streets, parks. `hoods.py` names the neighbourhoods. `stock.py` reads the city's tax roll.
Run `pnpm mhi:draw` after editing the drawing, `pnpm mhi:stock` to re-read the records, `pnpm mhi:test` to check the town.
The generator side is `src/citygen/manhattanIsland.mjs`; the town's id is `manhattan-island`. Players are not offered it yet.
Pictures in `study/` are studies from a plain drawing program, not the game's own graphics.

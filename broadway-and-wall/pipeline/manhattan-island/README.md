# The handmade Manhattan

`draw.py` is the drawing: coast, streets, parks. `hoods.py` names the neighbourhoods. `stock.py` reads the city's tax roll.
Run `pnpm mhi:draw` after editing the drawing, `pnpm mhi:stock` to re-read the records, `pnpm mhi:test` to check the town.
The generator side is `src/citygen/manhattanIsland.mjs`; the town's id is `manhattan-island`. It is the Manhattan the New Game screen offers.
Pictures in `study/` are studies from a plain drawing program, not the game's own graphics.

## The benchmark town

Fixed on 2026-12-22, so every measurement is of the same town: `manhattan-island`, size `island`, build-out `metropolis`,
map seed 20261216, economy seed 777 (14,950 lots). The seeds are Great City's, so the two compare directly.

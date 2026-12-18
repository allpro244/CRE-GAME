# Prompt: more beautiful facades for Broadway & Wall

Copy everything below the line into the other AI.

---

You are working on **Broadway & Wall**, a city-building real-estate game. The city is drawn by **Godot 4.8 (Forward+)** from **Blender** assets. Repository: `allpro244/CRE-GAME`. All the code you need is under `broadway-and-wall/prototypes/street-block/`. Read `AGENTS.md` at the repo root first and follow it.

## Goal
A. Make the **existing building facades** more beautiful and more detailed.
B. Design **new facade styles for each category**, beautiful and detailed, and add them to the game.

Use Blender (5.3), Godot shaders, and any free CC0 textures or tools you find useful (Poly Haven, ambientCG). Nothing paid, and nothing that isn't CC0 or public domain.

## How facades work today (read these files first)
- `godot/facades.gd`: the pattern book.
  - `FAMS` holds one row per facade family, for example `brick`, `brownstone`, `castiron`, `deco`, `terracotta`, `glass`, `fins`, `diagrid`, `brutalist` and `pomo`.
  - A key like `brick#hood` is a variant of `brick`.
  - Each row sets a kind (`K_*`), a wall texture (`T_*`), the bay and floor sizes, the window size and shape (`W_*`), the lintel (`L_*`), the palettes, the trim, the cornice type and so on.
  - `family_for()` / `parent_family()` decide which family a building wears, from its class, year, height and district.
- `godot/walls.gdshader`: draws **every** family from one material, reading the family's row from uniform tables. A city is **one wall draw call per 120 m cell**, whatever the number of families. Windows, lintels, piers and spandrels are drawn in this shader, not modelled.
- `godot/world.gd` `_wall_kit()` and `_build_cell()`: real 3D pieces on the walls, such as cornices, parapets, fire escapes, balconies, canopies and stoops. Kit meshes come from `blender/build_kit.py` (`assets/kit/*.glb`), placed with MultiMesh.
- `tools/fetch-assets.sh`: the CC0 wall textures (`WALL_TEX`).
- Category = building class (office, multifamily, retail, industrial, mixed) crossed with era. The old map's rules are mirrored in `src/map/real/facades.ts` (familyFor); keep the two in step if you change which family a building gets.

## What "more beautiful and detailed" should mean
- **Depth and shadow.** Real window reveals, sills, lintels, cornices with dentils and brackets, rustication at the base, pilasters and belt courses. Prefer shader relief (normal and parallax from the bay pattern) and a few shared kit meshes over modelling each building.
- **A proper ground floor.** Shopfronts with bulkheads, transoms, sign bands and recessed doors; lobbies for offices; stoops for houses.
- **Material truth.** Mortar lines, stone coursing, weathering at sills and under cornices, slight variation per bay, glass that reflects the sky. No identical repeated tile visible from the street.
- **Variety without chaos.** Each family has 3–5 variants. Palettes stay believable for the era and place.
- Look at real streets for reference: SoHo cast iron, Brooklyn brownstones, Midtown deco, Chicago school, mid-century curtain walls, contemporary rainscreen and fins.

## New styles to propose and build (B)
For each category, propose at least 2–3 new families. Write each as a row in `FAMS` plus any shader branch it needs, and update `family_for()` so they actually appear. Some ideas:
- **Houses / walk-ups:** Italianate with bracketed cornice, Queen Anne, Federal, Second Empire mansard, Beaux-Arts tenement.
- **Office:** Chicago school with Chicago windows, Beaux-Arts bank, Art Deco setback with spandrel ornament, International Style ribbon, high-tech exposed steel, contemporary terracotta baguettes.
- **Retail / mixed:** cast-iron palazzo, early-20th-century department store, mid-century storefront with a canopy, glazed corner showroom.
- **Industrial:** daylight factory, sawtooth mill, brick warehouse with loading docks, corrugated shed with clerestory.
- **Residential towers:** red-brick postwar, white-brick, contemporary balconied, timber hybrid.

## Hard rules (the game must stay fast on every PC)
1. **Performance is a requirement, not a nice-to-have.** Keep one wall material and one draw call per cell. Any new kit mesh stays under **1,500 triangles**, and gets a simplified far copy or a visibility range. Don't add per-building materials, per-building textures or real-time lights. The owner benchmarks on a PC (`BENCH.md`, `bench.ps1`): report draw calls and triangles before and after (the `--shot` and `--shot-tris` flags in `godot/shell.gd` print them).
2. **Don't change game rules or numbers.** This is purely visual. Don't touch `src/engine/`, `engine-rs/`, prices, or which lots exist.
3. **The browser map (`src/map/`) is frozen.** Don't polish its drawing; only keep `facades.ts` family choices in step if you change them.
4. **Small PRs into `main`,** one family group per PR. Each PR has before/after screenshots of the same street, taken with `godot --path <project> -- --shot=out.png --walk=x,y,yaw` (street level) and an overview `--shot`. Merge only when the `smoke` check is green.
5. **CC0 only,** credited in the asset fetch script.
6. **No model or AI names** in commits or PRs.

## First time in this repository: read this
- **Other agents are working here at the same time,** mostly on the engine (Rust port) and the month. Stay out of `src/engine/`, `engine-rs/`, `src/godot/bridge.ts` and the month code. Pull `main` often, and expect merge conflicts in shared files. Resolve them by merging `main` into your branch; never force-push, never rebase someone else's branch.
- **Start every branch from the latest `origin/main`.** If you can't see `broadway-and-wall/`, you're on the wrong ref. Ignore `cursor/*` branches and anything named Groundwork, New Amsterdam or Meridian: those are stale.
- **Set up the Godot project first: `tools/bootstrap.sh`.** It installs Godot 4.8 and Blender 5.3, fetches the CC0 textures, and builds the street kit and the cars. Without it, the street kit is never built, so pictures are missing the trees, benches and other street props, and a "before/after" can lie.
- **A cloud machine renders in software (about 0.5 fps).** Use it to see whether things look right, never to judge speed. Count draw calls and triangles instead; the owner measures speed on the PC.
- **Don't run `pnpm check`:** it takes 1-2 hours and runs nightly. The PR gate is the ~35 s `smoke` check. Before a PR, run `npx tsc --noEmit -p .` in `broadway-and-wall/` and a Godot parse (`godot --headless --path <project> --quit`, and look for SCRIPT ERROR).
- **Changes to `facades.gd` or `walls.gdshader` affect every building in the city.** Check a wide view and a street view every time, in daylight and at night, and in snow (the walls take a snow tint).
- **Keep the old browser map frozen** (`src/map/`), except for the family names in `src/map/real/facades.ts`.
- **Save tokens:** don't read whole large docs (`HANDOFF.md`, `ECONOMY.md`, anything in `archive/`). Use grep and line ranges.
- **Don't commit secrets or large binaries.** Generated `assets/` come from scripts; commit the script, not the output, unless the repo already tracks that asset.

## Deliverables
1. A short plan: the existing families you'll improve, the new families per category, and the techniques (shader relief, kit meshes, textures).
2. PRs, in this order:
   - shader detail that lifts every family at once (relief, weathering, ground floors);
   - better cornices, sills and storefront kit pieces;
   - the new families, a category at a time.
3. For each PR: screenshots, draw calls and triangles before/after, and what changed.

# Every PC, from average to powerful (the owner's standing plan, 2026-12-17)

Owner: *"I want to consider this game being used on average CPUs by other people in the future while maximizing the
usage for powerful CPUs."* Every change to the engine, the month, the desktop app or its graphics follows this.
Measurements behind it: `CPU_USE_REPORT.md`.

## The rule

**The same game on every PC, only faster or slower.** A month is byte-for-byte the same on 4 cores and on 16, so a
save, a replay or a seed never depends on the machine. The simulation never does less work on a weak PC.
Graphics may scale freely: they are pictures, not the game.

## How

1. **Waste first, on one core.** An average CPU has a fraction of a big one's cores but nearly its speed on one.
   Every waste removed helps every player equally, so it comes before any threading. Profile the native month
   (`tools/native-bench`, callgrind; `CPU_USE_REPORT.md` section 8 shows how) and remove lookups that walk lists,
   rebuilt indexes and needless copies. No game number changes; `test/rs-step.mjs` and `test/rs-drive.mjs` prove it.
2. **One worker pool, sized to the machine.** The engine reads the core count at start-up and runs parallel work in
   many small pieces (Rust: a pool such as `rayon`; each engine thread keeps its own `thread_local!` state). Pieces are
   combined in a fixed order, so the answer is identical whatever the pool's size. Every parallel step gets a proof
   that runs it on 1 thread and on N and compares the bytes.
3. **Leave room for the rest.** The pool leaves one core for Godot's drawing and one for the panels (WebView2), so a
   4-core PC does not stutter while a month runs. The month played ahead (lane 1, `simClient.ts primeNativeAhead`)
   runs only when a core is spare.
4. **Graphics adapt.** First start: a short test picks the quality level; the player can change it. Traffic and
   crowd counts follow the level. The live city is capped at the screen's refresh (`shell.gd _apply_pause`).
5. **Measure both ends.** `bench.ps1` gains a flag that holds the game to 4 cores (Windows processor affinity), so
   one run on the owner's PC measures an average machine as well as the full one.

## The order (update as each lands)

| step | state |
|---|---|
| Fixes 1-5 of `CPU_USE_REPORT.md` (frame cap, two slow steps, month ahead, JSON off Godot's thread, state kept held) | done, PR #1528 |
| Single-core clean-up round 2: string compares (~14% of the month) and `JsMap::set`'s index walk (~8%) | done: ~8% off the month (desks' lead districts and owner set, `JsMap::set` place by binary search) |
| Round 3: profile again (`pow`/`exp`/`log` ~11%, allocation ~12%, SipHash maps ~4%) | next |
| Worker pool sized to the machine, first parallel step with its 1-vs-N proof | next |
| `bench.ps1 -Cores 4` | next |
| Graphics quality picked by measurement | later |
| Firms decide at the same time (`ENGINE_SPEED_OPTIONS.md` option 2; ~1.5x on many cores) | needs the owner's approval: changes behaviour |

## Not done, and why

- Land prices on helper threads: measured at ~2% of the native month (Rust prices land far faster than TypeScript
  did). Not worth a thread.

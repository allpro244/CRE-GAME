# Engine speed: more cores, and a rewrite in Rust or C++?

Written 2026-12-12 at the owner's request ("explore rewriting the code in C++
or Rust and compare and contrast"). Measurements, not opinions; nothing here
was built when it was written; option 2 step 1 has since landed (below). Where the month's time goes and what has already been cut is in
`OPTIMIZATION_HANDOFF.md`.

## Where we are

A late month on the giant map (year 20, 129 firms, ~640 listings) went from
~11 s to ~7.4 s on this machine with the December work (buyer screen, room
memo, the broker's opinion for stressed firms). The engine is 118k lines of
TypeScript in 126 files, run in one web worker; a second worker closes the
next month ahead while the player reads. A Ryzen 7 9800X3D has 8 cores / 16
threads; the game uses one for the month and one for the guess.

Share of a late giant month (profile, 2026-12-11, after #1160):

| part | share |
|---|---|
| firms' own month (tickRivals + off-tape hunting) | ~50% |
| pricing the tape's rooms (reviewTape before the settle) | ~12% |
| settling the tape (answerTape) | ~6% |
| street leasing, city growth, households, land queue | ~18% |
| garbage collection | ~10% |

## 1. More cores in the browser

**Why splitting today's month does not pay** (measured 2026-12-11): the
month is a chain — each firm acts on what the firm before it changed — and
the read-only stretches sit in the middle of it. A helper core needs the
state as it is at that moment: 31 MB, ~0.1 s to serialise and ~0.3 s to
rebuild here. The biggest stretch (a stressed firm weighing its deeds) was
~0.2 s. The page is one HTML file opened from disk, so the browser gives it
no shared memory (that needs COOP/COEP headers from a server), and the engine
is synchronous, so it cannot wait on a helper mid-month without being
rebuilt into stages. Net: ~4% at best.

**Option 2 — firms decide at the same time, from the month's opening
state.** *The owner said no (2026-12-22): it changes how games play out. Not to
be built or proposed again; what follows is the record.* Real firms do: each reads the same market on the first of the month
and acts; the market sorts out who gets the deal. Design:

1. *Decide* (parallel): each firm's month runs against a frozen copy of the
   state at the start of the month and returns **intents**, not writes — "bid
   $X on deed D", "list deed E", "draw $Y on the line", "break ground on F".
   The 31 MB copy goes to each helper once a month (the close-ahead worker
   already does this for the whole month), rebuilt in parallel.
2. *Settle* (one thread, fixed order): intents are applied in a deterministic
   order with today's rules deciding conflicts — two firms after the same
   deed meet in its room; a bank's room is consumed in order; an intent that
   no longer fits (cash spent elsewhere) fails as a real deal fails. Same seed,
   same result, every run.
3. Everything that is not a firm's decision (leasing, the economy, city
   growth, households) stays sequential.

Expected: ~60% of the month spread over 7 helpers. Amdahl with the copy:
1 → 0.40 + 0.60/7 + ~0.05 ≈ 0.54, **about 1.7–1.9x on a late month** on an
8-core machine; less on 4 cores (~1.4x). It changes behaviour — firms no
longer see each other's moves within the month — so it needs the owner's
approval and the market checks the buyer screen went through (sales, time on
market, best bid over appraisal, conserve, baseline, firm variety). It is a
rebuild of the firm's month (COMPETITORS_STEP6_FIRM_MONTH.md is its shape):
every write in `tickRivals` and `tickOffTape` becomes an intent. Size: weeks,
in ~10-15 PRs, each landing behind a switch with the same-seed check.

### Option 2, step 1 (landed 2026-12-12): land prices on helper cores

Approved by the owner ("yes, start option 2"). Measured first, before any
intents: of a late giant month's firms' turn, the biggest single cost was the
land price — ~4,600 lots priced from scratch, one after another, once the
market moved as the turn opened (`landPsfNow`, ~15% of the month). A land
price is a function of the lot and the land market only, and that market
holds still from the moment the firms' turn opens. So:

- The month is a generator (`sim.ts tickMonthSteps`) that pauses once, as the
  firms' turn opens. `advanceMonth` runs straight through it, exactly as
  before; `advanceMonthWith(…, helpers)` / `advanceUntilAttentionWith` await
  the helpers there.
- At the pause the town's lots are dealt into shards: one is priced here
  while the helpers price the rest on a copy of the land market (the econ
  without the street and flat rolls and the history, ~0.45 MB). Their prices
  go into the land memo for lots it does not hold yet (`value.ts
  landPricesFor` / `seedLandPrices`). Only the prices travel (8 bytes a lot,
  transferred): the residuals behind them would be 22 MB a month and buy
  little more (880 of the 1,020 ms come from the price alone).
- The browser: the page starts `min(7, cores − 3)` more sim workers as
  helpers (`?helpers=off` / `?helpers=N`) and hands each lane's worker a port
  to each (`state/simClient.ts helpersFor`). A helper that does not answer in
  20 s is dropped and its lots are priced when read — the same numbers.

**No behaviour change.** Checked: `test/helpers-determinism.mjs` (giant
year 20, 3 months + a span, with `MEMO_CHECK=1` re-striking every price a
helper hands over: identical), `test/worker-determinism.mjs` (real sim
workers with two helpers vs the plain worker, 6 months + a Year span:
identical), `tools/perf-identical.mjs`, `test/memo-purity.mjs`,
`test/playable-loads.mjs` (the playable opens with two helpers and they
answer the month's shards).

**Measured** (giant, year 20, this 4-core machine): 6.68 s → 5.73 s a month
with 3 helpers (−14%). With 7 helpers on 4 cores it is only −5% (the cores
are oversubscribed), so on an 8-core desktop the expected cut is the same
~14–15%: the prices take ~1.5 s on one core and ~0.2 s spread over eight.

**What this says about the rest of option 2.** The cheap part was cheap
because a land price needs only the lot and a 0.45 MB market. A firm's
decision needs the firm, its book, its banks and the tape — in practice the
whole 31 MB state — and each helper would be sent its own copy every month:
~0.1 s of the month's thread per helper to send (7 helpers: ~0.7 s) and
~0.3 s to rebuild on each. Against the ~3.4 s of the firms' turn left after
this step, that is ~1.4–1.5x at best on 8 cores, not the 1.7–1.9x estimated
above, and it still needs the behaviour change. The next exact candidates
are more of the same kind (prices with small inputs struck at a pause: the
land reads before the firms' turn, the class surveys); they are worth a few
per cent each.

## 2. Rewriting the engine in Rust or C++

### Measured: the same arithmetic in three languages

Two kernels cut from the engine's own hot paths, identical inputs and
identical results (checksums match to the last digit), this machine, best of
runs (`tools/lang-bench/`: `node kernels.mjs`; `rustc -O kernels.rs`; `g++ -O3 -march=native -std=c++20 kernels.cpp`; `dotnet run -c Release` in `cs/`; JS on Node 22, Rust 1.x `--release`, C++ g++ -O3
-march=native):

| kernel | JavaScript | Rust | C++ | C# (.NET 8) |
|---|---|---|---|---|
| 1. underwriting arithmetic (gapYears / noiPath / price solve, 500k deeds) | ~720–900 ms | ~275–340 ms | ~310–430 ms | ~270–450 ms |
| 2a. loan-book index, as written today (string keys, maps, small objects) | ~420–550 ms | ~200–300 ms | ~240–300 ms | ~470–710 ms |
| 2b. the same index, data-oriented (integer ids, flat arrays) | ~18–28 ms | ~8–17 ms | ~6–10 ms | ~16–23 ms |

C# was added 2026-12-12 at the owner's question ("are you positive Rust will
be better than C# or C++?"): `tools/lang-bench/cs/` (`dotnet run -c Release`;
the same kernels, written as a straight port would be, the same checksums).
On the arithmetic it matches Rust; on code shaped like most of this engine
today (string-keyed maps of small objects) it is no faster than JavaScript;
on the data-oriented layout it is about twice Rust's and C++'s time. It also
keeps a garbage collector.

What that says:

- **A straight port is about 2–2.5x faster**, Rust and C++ alike. That is
  the language: no garbage collector, compiled ahead of time, compact
  structs.
- **The data layout is worth 20–30x, in any language.** 2a → 2b is the same
  work with records as integers and arrays instead of objects keyed by
  strings. JavaScript with typed arrays (19–28 ms) beats Rust and C++ on the
  current layout (210–300 ms). A rewrite only pays its full value if it also
  changes the layout, and the hottest indexes can take that layout in
  TypeScript today.
- Rust and C++ are within noise of each other on this work.

### In the browser

Rust (and C++ via Emscripten) compiles to WebAssembly, which runs in the same
page: typically 1.2–1.5x slower than native, so a straight port is ~1.5–2x
over today's JavaScript. WebAssembly threads need shared memory — the same
COOP/COEP headers a file opened from disk cannot have — so the playable as one
HTML file would still run single-threaded. A desktop wrapper (Tauri, which is
Rust) serves the page with those headers and could also run the engine
natively with real threads (rayon).

### Compare and contrast

| | stay TypeScript | Rust | C++ |
|---|---|---|---|
| single-thread speed | 1x (data-oriented hot paths: big local wins) | ~2–2.5x port; more with data-oriented layout | same as Rust |
| threads | workers + copies; option 2 ≈ 1.7–1.9x | native threads (rayon), safe by construction; in the browser only with COOP/COEP | native threads, data races are on you |
| memory / GC | ~10% of the month in GC | none | none |
| safety | memory-safe | memory-safe, and data-race-free | neither; bugs show up as crashes or silent corruption |
| browser | it is the browser | WebAssembly (good tooling: wasm-bindgen) | WebAssembly (Emscripten; heavier) |
| cost of the rewrite | — | 118k lines; every rule re-checked against the TS engine month by month (perf-identical-style, across languages: floating point must match op for op, `Math.pow`/`exp`/`log` included) | same, plus manual memory management |
| the UI | unchanged | engine in Rust, UI stays React; state crosses the boundary (serialise or shared buffers) | same |
| who can work on it | the repo's agents and tools today | fine | fine, riskier |

If the engine were ever rewritten, Rust over C++: the same speed, memory and
thread safety enforced by the compiler (this engine is a large, constantly
edited rule set: a data race in C++ is a silent wrong number, the exact fault
CLAUDE.md is written against), and the better WebAssembly toolchain.

### Recommendation

1. **Do not rewrite now.** A full port is months of work for ~2x on one
   thread, and every rule would need re-proving bit for bit across languages.
2. **Take the layout win in TypeScript first**: the hottest indexes (the
   loan book, desk rooms, the firm window, the tape) as integer ids and typed
   arrays. The kernel says that is where the 20x lives; GC falls with it.
3. **Option 2 (simultaneous firm decisions)**: the owner said no (2026-12-22).
   The other cores read ahead for the one that decides, in the same order, and
   every month stays the same (`CPU_USE_REPORT.md`).
4. **If a rewrite is still wanted after 2 and 3**, port the engine's pure
   pricing core (underwriting, plans, land residuals) to Rust → WebAssembly
   first, behind the same-seed check, and measure the whole month before
   going further.

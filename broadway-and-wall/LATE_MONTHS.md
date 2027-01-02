# How long a month takes in a mature Great City

## Repeat the measurement

Use one machine, a quiet CPU, the same Rust toolchain and the same profile. Start in
`broadway-and-wall`. For a comparison with an earlier revision, use the same benchmark
sources on both sides. The benchmark lives under `src/bin` and does not ship in the game.
The example below uses the parent of this change as the baseline.

```sh
before=645fb71da34b6dbad08fc0ca4385bddce0a35dee
out=$(mktemp -d)
git worktree add --detach "$out/old" "$before"
cp engine-rs/src/bin/month-bench/*.rs "$out/old/broadway-and-wall/engine-rs/src/bin/month-bench/"
(cd "$out/old/broadway-and-wall/engine-rs" && cargo build --locked --profile typed --features typed-state --bin month-bench)
(cd engine-rs && cargo build --locked --profile typed --features typed-state --bin month-bench)
base="$out/old/broadway-and-wall/engine-rs/target/typed/month-bench"
new="$PWD/engine-rs/target/typed/month-bench"
export BW_LANES=4
node tools/late-months.mjs prepare "$out/town" "$base"
node tools/late-months.mjs compare "$out/town" "$base" "$new"
node tools/late-months.mjs books "$out/town" "$base"
node tools/late-months.mjs stress "$out/town" "$base" "$new"
```

Keep the checkpoints to repeat the comparison without playing 100 years again. Use
`compare DIR BASE NEW 3 25,50` for three runs of just those two years. The first
measured window starts at month zero, the 25th at 288. All twelve months count,
including the year change. The same `career` command can run a single slow month,
for example `"$new" career "$out/town" 288 289 --steps`.

* **Observer.** Great City, natural streets, Metropolis, map seed 20261216, game seed
  777, $2.5 million. Advance with no player orders. Check the stop rule each month.
  To continue past a game over, the observer clears the game-over flag and sets cash
  to $6 million as described in the repository's long-run checks. The log records
  every such intervention. It never changes the engine's handling of a live game.
* **Stress test.** Branch from the observer one year before each test. Spread 96
  purchases of built properties across that year using the game's quotes, closings
  and actual listings. Supply outside cash to fund them, ask for 60% financing,
  enable automatic leasing and list five holdings for sale. The fixture logs the
  external capital. There are no further purchases or cash injections by the setup
  in the measured year. These are controlled workload tests. They do not estimate
  what a player would normally own or earn.
* **Comparisons.** For each window the two programs start from the same save in
  fresh processes. The default is two runs with the order reversed on the second.
  The tool fails on any differing whole-state or transfer fingerprint, any different
  restart, an incomplete window, or a year whose average rises over 10%. The stress
  test also guards the slowest month. `LATE_LIMIT` controls the fractional time
  tolerance. Recheck timing failures on an idle machine. The separate
  `late_appraisal` Rust test runs in CI and detects city-sized allocations without
  using wall time.
* **Reading the data.** `career.json` contains the uninterrupted run.
  `compare-N.json` and `stress-N.json` contain individual months and summaries for
  N lanes. The timer for `run` covers the native month, including its prologue.
  Step clocks are inside this timer. The stop check, a state copy for passing,
  writing the state with its field offsets, taking it back, and verification are
  outside it. On Linux the tool records process RSS just after the stop check and
  CPU time across all threads for the month. Divide the latter by wall time for
  average occupied cores. The CPU clock is quantized to OS ticks. RSS includes
  retained allocator pages and is neither peak memory nor desktop-wide memory.
  The harness does not include a click, the renderer, saving or WebView delivery.

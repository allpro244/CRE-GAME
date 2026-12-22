The measuring code behind `../LAND_VALUE_FINDINGS.md`. Not game code, and nothing builds or runs it.

- `scratch-engine.patch`: against main b53cb6d. Adds `src/bin/landval.rs` (open, years, echo), `farstudy.rs` and switchable rules. Apply it in a scratch copy only.
  Build: `cargo build --profile typed --features typed-state --bin landval`.
- `mk.mjs` makes the towns: small:village:1, small:village:2, small:harbour:3, small:harbour:5, small:metropolis:4, small:metropolis:6, giant:metropolis:1.
- `jobs.txt`: the runs. `BW_SW` is the rule set: 0 today, 32 every height, 39039 the draft plan, 131072 no start price.
- `*.py` read the results. Their paths point at the scratch folder they ran in.
- The FAR on its own test must use `farstudy static`: in `landval open` the FAR switch does nothing, because it is read when a town loads.

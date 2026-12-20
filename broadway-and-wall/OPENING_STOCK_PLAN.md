# Opening stock · plan 22

1. Keep earlier plans reproducible. Remove the guaranteed landmark from new towns. Let actual tower proposals compete with cheaper low-rise construction on the same land. Retain the realized building's date, envelope and use.
2. Measure frontage from the arterial graph. Build an index of earlier employment by construction period. Let station access, working waterfronts and prior clusters inform the choice between workplace and housing. Distinguish truck sheds from inherited loft stock.
3. Balance on lettable area. Reconcile final housing counts, jobs, roof heights and assessments. Show the off-map component of market inventory independently of land a player can buy.
4. Compare paired seeds across sizes, densities and Manhattan extents. Check the Tremont parcel, geography, class mix, deterministic saves and native conservation before merging.

These are opening approximations. Historical bids use present-value equivalents, not a backcast of historical rents. Never require a landmark, a share ceiling or a target count of centers. Preserve the existing regional demand curves, property-level leasing and subsequent redevelopment underwriting.

## Verification

Run `node test/opening-stock.mjs --manhattan` to verify plan 21 Natural and Classic parcel hashes, deterministic plan 22 generation, the Tremont warehouse, mixed unit counts, earlier employment, acquisition costs and Manhattan survey categories. Earlier plans keep the old landmark and gross mix rules.

Comparison with the audit uses seeds 42, 12007 and 550991 at Village, Provincial and Metropolis across all five Natural sizes. Each largest share divides a deed's rentable component by all mapped rentable space of that use. Report shares as diagnostics only.

| 45 matched runs | Plan 21 | Plan 22 |
|---|---:|---:|
| Median largest office share | 16.8% | 10.9% |
| Largest office above 20% | 19 | 8 |
| Single office building | 3 | 0 |
| Only one office district | 29 | 28 |
| Industrial above four floors or pure retail above two | 10 | 0 |
| Maps missing every arterial distance | 45 | 0 |
| Median mixed residential SF per unit | 1,295 | 900 |
| Tallest building observed | 66 | 52 |

Total mapped rentable area in this sample fell 7.4%. Both the end of peak promotion and the cost screen affect opening inventories. The regional scale calculation therefore also changes. The coverage of the office market by secondary districts changed little. Most E9 stock remains stacked workshops or lofts. Do not infer a national distribution-center mix or a proven historical absorption rate from this model.

Two Hamlet/Metropolis games at run seed 12345 completed 24 months with no player actions. At map seed 12007 the former 38-story Tremont warehouse opens at one floor with two leases and 3.48% of mapped industrial stock. Tests also covered all six Manhattan extents at Metropolis on seeds 42 and 12007. Survey categories guide siting, without trying to recreate each actual structure. The market inventory display preserves the engine's regional inventory buffer.

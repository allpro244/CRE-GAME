# What the private holders paid before the opening (design)

## The fault

At the opening every private holder's keep is read off a price it is
assumed to have paid: today's value (holderFloor.ts `revealHolding`, a [K]
judgement, "the market price is the best estimate of what a holder of
record paid, in today's money"). The revealed premium then puts every
holder's floor a round trip over the broker's value, F ≥ V(1 + c_buy)/(1 − c),
on every deed at once. No private owner lists until the market moves off
the opening; reviews list from about month 12, and the opening's supply
comes from the firms alone (rivals.ts `openingFirmReviews`).

The tax basis says something else about the same purchase
(`holderBasis`): bought in its in-service year at today's value in real
terms, carried back by CPI-U, on the assumption that commercial property
holds its real value [D: Eichholtz 1997]. Two readers, one purchase, and
neither has the price.

## The record

A holder of record bought its deed in its in-service year
y = max(holder.since, yearBuilt) (`holderBasis`, unchanged) at the market
of that year. What the market was then is not something the town can
compute: it has no history before the opening. It is the nation's, an
exogenous input like CPI-U, and it is on the public record:

- the US commercial real estate price index, Federal Reserve Financial
  Accounts Z.1, FL075035503 (FRED BOGZ1FL075035503Q), annual average,
  1946-2001 [S];
- CPI-U, already in holderFloor.ts (`CPI_U`) [S].

Its real level against the opening year,
R(y) = (CRE(y)/CPI(y)) / (CRE(2000)/CPI(2000)), runs 0.92 (1950), 1.00
(1960s), 1.16 (1980), 1.10 (1989), 0.76 (1993), 1.00 (2000).

The price the holder paid, in today's money, is the deed's value today
scaled by that level: P = V · R(y). In the year's own dollars it is
P · CPI(y)/CPI(2000) / (town inflation), the basis. Before 1946 the series
does not exist and R is 1 (the old assumption, now only where there is no
data).

What is NOT in it: the deed's own history (its condition then, its
tenants then). Those enter the keep and the price alike, so they cancel in
the premium the purchase reveals; the market's level does not, and it is
what makes one holder's required return differ from another's.

## What reads it

1. `revealHolding` reveals the premium on P instead of V. A holder that
   bought in a trough (P < V) required more than today's market pays and
   its floor sits under the market: it lists when its review falls, from
   month 1. One that bought at a peak (P > V) overpaid; its keep is the
   price it paid (kx) and it holds.
2. `holderBasis` takes B from P for a pre-record purchase, so the gain the
   floor taxes is on the same price.

No draws: the in-service year is the register's (already dealt), the index
is data, the rest is arithmetic.

## Measurement

`p/tape.mjs` (seed 12007, 4242): new listings a month by seller and
reason, months 0-24, and trades by month 24, before and after. Paired
baseline on 4 seeds. `test/revealed-premium.mjs` still holds for a deed
bought in the game.

## Result (2026-12-10)

Opening tape, seed 12007, before -> after:

| | before | after |
|---|---|---|
| holder listings at month 0 | 0 | 56 |
| holder review listings, months 1-12 | ~13 | ~57 |
| live holder listings in year 1 (monthly range) | 2-11 | 22-42 |
| trades by month 24 | 218 | 236 |

`test/revealed-premium.mjs`: 805 opening held reads, the reveal price is
`value x realCreLevel(inServiceY)` on every one, and the basis matches on
every one. 226 holders bought below today's real level, 531 above.

Paired baseline, 4 seeds (12007, 4242, 73303, 550991) x 300 months, before
the change vs after, both on the same main:

- land median +32% ± 10% (t 3.1, up on 4/4 seeds); p10 +71%, p90 +21%.
  More early sales leave more comps for the land read.
- industrial rent index +5.3% ± 0.6% (t 8.8, 4/4); retail vacancy -14%.
- buildings -0.6% (t -4.0), demolitions 6.8 -> 10.3 (t 1.7).
- No other metric moves at |t| > 2. No bank failures either side.

conserve: 3 seeds, 658 months, none out of balance.

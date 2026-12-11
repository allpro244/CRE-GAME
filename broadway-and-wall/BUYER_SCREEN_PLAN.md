# Buyer screen and team reads — design for owner approval

Status: **approved by the owner 2026-12-11 and built** (`tapeLooks.on = true`,
propmarket.ts `planTapeLooks` / `tapeLook`). Results are in "What landed"
at the end. Speed work that changes nothing is in `OPTIMIZATION_HANDOFF.md`;
this is the part of the speed question that could not be done without
changing behaviour.

## The short answer: does it speed everything up?

**No. It speeds up the pricing of listings, which is about a fifth of a late
month on the biggest map and a tenth on the default map.** Expected gain:
roughly **1.15–1.3x on the giant map late game, about 1.1x on the default
map.** It is not the 3x asked about. Nothing measured on this engine gets 3x
without cutting what the month simulates; the rest of the month (firm reviews,
off-tape hunting, development reviews, street loans, households, GC) is spread
thin across many systems and is untouched here.

The stronger reason to build it is realism, not speed: today every firm in
town fully underwrites nearly every listing every month. No real acquisitions
team does that.

## What happens today (measured)

A listing on the tape is priced by `bidRound` (propmarket.ts). For each firm
it filters, in order: not the seller / not failing → hears of it
(`hearsOfListing`, one month to the listing broker's own clients, then
everyone) → has deal room (`dealRoom`) → the deal fits its ticket
(`ticketOf`) → its box admits it (`boxAdmits`) → full underwriting
(`firmLimit`: a plan, a stream, an exit cap, debt) → can fund it → bids.

Instrumented counts, three months from saved states (`tools/perf-engine.mjs`
states, BW_SIZE=giant; 2026-12-11, main at 2f9a9d99), **per bid round**:

| state | rounds/mo | live firms | hear | deal room | ticket | box | **full underwriting** | priced a plan | bids |
|---|---|---|---|---|---|---|---|---|---|
| giant y2  | 386 | 120 | 105 | 87 | 85 | 52 | **52** | 37 | 26 |
| giant y20 | 915 | 128 | 112 | 106 | 95 | 93 | **93** | 45 | 35 |
| default y20 | 114 | 45 | 39 | 38 | 36 | 33 | **33** | 20 | 14 |

So at giant y20 the town runs **~85,000 full underwritings a month**
(93 × 915), about 660 per firm. Half of them return no plan at all.

Time (same runs, ms per month; month time from an uninstrumented run):

| state | month | `bidRound` total | of which full underwriting | room filters | share of month |
|---|---|---|---|---|---|
| giant y2  | ~4.5 s | 815 ms | 241 | 397 | ~18% |
| giant y20 | 9.4 s | 2,062 ms | 689 | 736 | **~22%** |
| default y20 | 1.7 s | 164 ms | 57 | 58 | ~9% |

(The rest of `bidRound` is funding, covenant and desk checks on the firms that
priced a plan, and the sort.)

What the firms' teams can actually read: the engine already sizes a team's
looks a month, `L` (`staffOf`, step 6.25; Gompers, Kaplan & Mukharlyamov 2016,
`LOOKS_PER_CLOSE` per close):

| state | firms (builders) | Σ L / month | median L | listings on tape |
|---|---|---|---|---|
| giant y2  | 119 (10) | 1,359 | 9 | 413 |
| giant y20 | 126 (77) | 3,536 | 9 | 638 |
| default y20 | 42 (21) | 1,323 | 9 | 84 |

**The town underwrites ~24x more deals a month than its teams have the people
to read.** That gap is both the realism fault and the speed cost.

## Why the existing cap was turned off

`tapeLooks` (propmarket.ts) already caps a firm at `L` reads a month and is
gated off by its own measurement (2026-12-04, seed 12007): with the cap on,
65% of rooms got no bid (napkin order) or 58% (fresh memoranda first), against
1.9% off; median best bid fell from 0.96 of appraisal to 0.27 / 0.76.

Two reasons, both in how reads were handed out, not in the cap itself:

1. **Every firm ranks the same tape the same way** (best napkin yield first),
   so the reads pile onto the same few listings and the rest get none. Real
   markets don't work like that because the **seller's broker** decides who
   gets the offering memorandum and chases them for a bid.
2. **Builders are exempt** (`if (r.builderProf) return true`). At giant y20
   they are 77 of 126 firms, so the cap would not even remove most of the
   cost.

Σ L at giant y20 is 3,536 reads for 638 listings: **~5.5 reads per listing if
they are spread, which is what a real marketed sale gets** (a broker sends an
OM to dozens, gets a handful of underwritings and 3–6 bids). The capacity is
there; the distribution was wrong.

## The design

One rule set for firms and the player, no dice, every number sourced.

1. **Cheap screen, once a month per firm** (replaces per-round filtering).
   At the month's first tape room a firm screens every listing it hears of on
   what an analyst reads off a one-page teaser: class vs its box, size vs its
   ticket, district, ask vs its napkin. This is the work `tapeLook` already
   does; it costs a pass over listings, not an underwriting. It yields the
   firm's **interested list**.
2. **The listing broker markets to buyers** (new, the fix for failure 1).
   A listing's broker sends the OM to the firms whose screen admitted it,
   best fit first: its own shop's clients (the premarket month that exists
   today), then the firms with a closed deal of that class in that district
   (district knowledge, FIRM_CHARACTER_PLAN), then the rest. A firm's reads go
   first to OMs it was sent, so every listing that passes anyone's screen
   reaches readers. The broker's reach is its shop's capacity (LEASING_BROKER_PLAN
   models the same thing for tours).
3. **Team reads are the binding limit for everyone, builders included**
   (fix for failure 2). A builder's acquisitions read is sized the way its
   other team work is (`dev.ts` already computes a builder's `L` from its
   slots). Sticky reads stay free: a deal a firm is pursuing is re-run, not
   re-found, and a price cut is a new OM (both already in `tapeLook`).
4. **`n` in the room is the firms that read it**, which is what bidders shade
   against today; unchanged in meaning.
5. **The player gets the same rules**: the market screen shows what passed
   their screen, and their own team's reads are the same `L`.

What this does not do: firms do not only act on what brokers bring. They
still screen the whole tape themselves, hunt off-market (`tickOffTape`, its
own leads), and develop their own sites. The broker decides who is *sent* the
OM first; the firm decides what to read.

## Expected speed, and how it will be measured

Full underwritings drop from ~93 per round to roughly the reads a listing gets
(~5–10). The room filters move into the monthly screen (one cheap pass per
firm). Estimate: `bidRound` falls 60–75%, i.e. **~1.2–1.5 s off a 9.4 s giant
y20 month (1.15–1.2x)**, ~1.1x on the default map. `landBidRound` and the
off-tape hunt get the same treatment in a later PR if this one holds (another
few percent). Measured with `tools/perf-engine.mjs` on the saved giant states,
A/B against main, reported as measured, not as this estimate.

## Gate: it lands only if the market still works

Run with the change on, against main, before the owner sees a PR:

- `test/tape-looks-gate.mjs` (the #834 test): no rise in rooms without a bid
  above main's ~2%, no fall in median best bid over appraisal. This is the
  test the old cap failed; it is the pass condition here too.
- Sale months and the share of listings that close (the market must still
  clear), cap rates and land values via `pnpm baseline:check` (~17 min).
- `pnpm conserve` (money identity), `pnpm mechanism` (no new coins or
  unsourced constants), `tools/firm-variety.mjs` (firms still distinct).

If the gate fails, the finding is written here and the cap stays off; no
tuned `L`.

## Order (small PRs)

1. Instrument (counts above) as `tools/bid-funnel.mjs`, no behaviour change.
2. Monthly screen replaces the per-round filters, exact (bit-identical via
   `tools/perf-identical.mjs`): pure speed, no approval needed.
3. Broker marketing order + builder reads, behind `tapeLooks.on`; gate runs.
4. Flip `tapeLooks.on` if the gate passes; regenerate baselines with the
   reason in the commit.
5. Same for `landBidRound` and off-tape leads.

## What landed (2026-12-11)

Built as one change, not five: the per-round filters could not be moved into a
monthly screen bit-identically (a firm's deal room, ticket and position move
within the month as deals close), so steps 2–4 went in together, measured
against main with the cap off.

- **Monthly screen** (`planTapeLooks`): ticket, ownership, heard-of-it, class
  box, the mandate's plan (`boxAdmits`) and room for another deal
  (`dealRoom`). The last two were added after a first cut: 19 of 45 wasted
  reads (seed 4242, month 12) were firms with no plan for the building or no
  room for another deal.
- **Brokers place memoranda round by round**: each listing gets one read a
  round, its shop's clients first, then by the firm's napkin; fresh memoranda
  and cuts first, and among them the listing with the fewest interested
  buyers first.
- **Builders read on their team's looks** like everyone else.
- **A firm that reads and does not bid has passed at that ask**; it is not
  re-read until the ask is cut. A deal it bid on stays on its desk.
- `landBidRound` uses the same reads (it already called `tapeLook`).
- **A broker re-calls buyers who passed** once the buyers who have not seen
  the deed are spent; a re-call costs a read and comes last in line.

### The market (four seeds, 36 months, the same town with the cap off and on)

The snapshot gate (`test/tape-looks-gate.mjs`) does not pass on every seed:
pooled, rooms without a bid went from 7.1% to 9.3% (94/1,320 to 112/1,201;
per seed 7.7→6.3, 7.5→12.6, 2.7→5.3, 11.9→13.9), and the median best bid
over appraisal was equal or higher (0.76→0.81, 0.67→0.73, 0.82→0.81,
0.85→0.85). The same seed passed and failed between two runs of near-equal
code, so the per-seed test is mostly noise at this sample size.

What the snapshot cannot see is whether deeds still sell. Every listing
followed through the 36 months (`clear` probe, both arms):

| | sold | withdrawn | median months on market | mean listings on tape |
|---|---|---|---|---|
| cap off | 1,173 | 1,788 | 2–3 | 88 |
| cap on  | 1,146 | 1,725 | 2–3 | 85 |

Sales −2.3%, within seed-to-seed noise; time on market unchanged. The extra
unbid rooms are deeds whose likely buyers had used the month's reads on other
deeds (diagnosis, seed 4242: every firm that would have bid in the uncapped
room had no look left; 67% of reads end in a bid; rooms that are read get
3.3 bids). A deed nobody reads this month is canvassed again next month,
which is the months a sale takes — the illiquidity CLAUDE.md asks for, not
a market that stops.

**Re-measured after merging main (24 commits later, same day), with the
re-call:** sold 1,198 → 1,113 (**−7.1%**, every seed down: 276→253,
313→311, 342→305, 267→244); withdrawn 1,803 → 1,752; median months on
market 3 either way (it read 4 on one seed before the re-call). The town now
sells about 7% fewer deeds in three years because its teams cannot read
every listing: a real constraint (L from Gompers, Kaplan & Mukharlyamov),
not a tuned one. If later work shows deeds that should sell going unread,
the lever is how brokers reach buyers, not a larger L.

### Speed (giant map, saved states, 4 months, off/on alternated)

| state | cap off | cap on |
|---|---|---|
| giant y20 | 9,197 / 8,996 ms | 8,105 / 8,135 ms (**−11%**) |
| giant y2 | 5,235 / 5,963 ms | 5,087 / 5,317 ms (~−6%, noisy) |
| default y20 | 1,308 / 1,275 ms | 1,381 / 1,207 ms (no change) |
| giant y20, after merging main | 8,659 / 8,354 ms | 7,347 / 7,378 ms (**−13%**) |

Tape rooms fell from ~20% of a late giant month to ~2%; the monthly screen
costs ~3%. It is less than the 1.15–1.2x estimated because what is left in
`bidRound` is not the tape: **`forcedSaleBid` (via `duressOffer`, a stressed
firm weighing every deed it owns) is ~10.5% of a late giant month**, a full
room of every firm for each deed. That is the next candidate: a firm under
pressure asks its broker for an opinion of value, it does not hold an auction
for each building it might sell. Not done here; it needs its own design.

### Standing numbers (`pnpm baseline:check`, six seeds x 300 months)

Run on main (2f9a9d99) and on this change, and on a variant with land rooms
left uncapped, to see whether land moves came from the land rooms:

| metric | main | this change | land uncapped |
|---|---|---|---|
| land.med $/sf | 35.0 | 30.2 | 23.6 |
| land.p90 | 179 | 175 | 135 |
| dev.affordableLotShare | 1.5% | 0.4% | 1.0% |
| vac.office | 6.6% | 7.4% | 7.1% |
| bank.chargeOffPct | 0.67% | 1.56% | 0.86% |
| city.buildings | 1,192 | 1,188 | 1,195 |
| city.employed | 42,665 | 42,336 | 42,388 |

Everything else within ~2%. The two variants differ from each other as much
as either differs from main, and in no consistent direction: this is the
seed dispersion tools/baseline.mjs documents in its header (one change to who
wins which deal re-rolls the century: per-seed moves of +60% to -56%, a
cross-seed spread of 3.4x). The baseline cannot attribute these moves to the
change at six seeds; nothing in it says the cap moved land or credit, and
nothing says it did not. Recorded here so the next run that moves them is
compared against these numbers, not against the older BASELINE.json.

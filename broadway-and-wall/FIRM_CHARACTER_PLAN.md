# Firms with character, under one rulebook (2026-12-10)

**The goal.** Firms of one kind of money should differ the way real ones do, and stay smart.
COMPETITOR_AUDIT.md Q3 measured the starting point:
- the kind of money explains 91–99% of the spread in firms' numbers for the same building;
- same-kind firms correlate 0.96–1.00 across buildings and pick the same plan 94–100% of the time.

They run one calculation on the same inputs. The fix is different inputs (what a firm knows, owns,
is good at, and whose money it runs), not different formulas, styles or feuds.

**The rule for every step (PARITY_PLAN.md).**
- Each mechanic is built once, in a module both sides use.
- A firm's valuation reads it, and the player's results come out of the same code.
- Nothing goes in rivals.ts that only firms get.
- Each step adds two checks to `test/rival-parity.mjs`:
  - the same building under either owner gets the same cost, letting result and loan terms;
  - neither side reads anything the other cannot see.

**How each step is measured.** A report, not a target to tune toward.
- `node tools/firm-variety.mjs`: the kind's share of the spread and the same-kind correlations should fall.
- `node tools/firm-iq.mjs`: bidding discipline, valuation error and returns must not get worse.
- `pnpm conserve` after anything that moves money.

## The steps, in order

### 0. Level the information (done)
- A firm reads a player's building from the street until the player is selling it:
  `value.ts asOutsider` / `hiddenFromStreet`, used by the unsolicited caller (`actions.ts walkAwayToday`, `unsolicitedBidder`).
  - Before, one firm's number for one deed moved $456K between the deed let and the deed empty and worn, with nothing disclosed.
  - `test/rival-parity.mjs` checks the number does not move before disclosure and does after.
- `tools/firm-variety.mjs` is committed as the yardstick. Its baseline is in "Baseline" below.
- The portfolio approach (portfolio.ts, the unsolicited call) now picks deeds by the let share the street sees and prices them deed by deed on the caller's own underwriting (`packageBids` under `asOutsider`). It used the player's true occupancy and the player's own appraisal times a drawn 1.00–1.09 (one draw removed: 143 → 142).

### 0b. A firm's pull on tenants is not its own record (done, 2026-12-11)
- `rivals.ts leaseW` was 1 / edge.leaseMonths times its staffing. The edge is letRecord.ts's record of the lettings that same draw produced: a loop with nothing under it. The player's buildings drew 1.
- Measured before the fix (4 seeds, years 5, 10, 15 and 20): the edge read exactly 1 in 14 of 16 samples. On seed 550991 at years 5 and 20, the draw ran 0.62–1.28, with no persistence (the correlation of a firm's edge five years apart was −0.00). The loop was mostly dormant, so it does not explain the variety numbers or the three high same-kind spreads in the baseline.
- Now the draw is the staffing share alone. The record is still kept and still read where a firm prices its own leasing.
- `test/rival-parity.mjs`: with every firm's record forced to half the market's months, no firm draws above 1. On the old code the highest draw was 2.00.

### 0c. In a credit squeeze a firm borrows what the desks write (done, 2026-12-11)
- `rivals.ts acquisitionLoan` and `packageFinance` took a flat 0.82 off a firm's own leverage whenever creditIdx fell under 0.8 [none sourced]. The desks already size the squeeze (`streetRefiProceeds`: the windows, the standards, their appetite), the same quote the player's loan comes from. So the squeeze was counted twice, and for firms only.
- Measured: creditIdx never fell under 0.8 in 20 years on 4 seeds (lowest 0.843, seed 4242), and the runs were identical before and after. The rule could only ever fire in a deeper crunch than these seeds produced.
- `test/rival-parity.mjs`: with credit shut, a firm's loan on a deal where its own covenant binds is the desks' quote ($267,200 both; $219,104 on the old code).

### Not simple, so not done here (measured in COMPETITOR_AUDIT.md)
- **97% of firm refinancings land in the balloon month.** The cause is stated at rivals.ts tickMaturities: firm loans carry no prepayment terms, so an early refinance would be free. The fix is putting the product's prepayment terms on firm loans, as the player's loans already have (the lenders' step, BANKING.md).
- **The distress cadence** (rivals.ts: a cushion of 0.4% of AUM, a sale every second month in arrears, a deed in lieu every third). Replacing it needs a cash forecast of the firm's own next months.

### 1. District knowledge, for both sides
- Beliefs (beliefs.ts) are split by class and district. An owner reads exact numbers for its own buildings and districts, its broker's deals, and the lagged survey everywhere else.
- Firms value buildings with it. The player's market pages show the player's own version, built on the same sources.
- **Owner's call before it lands:** this means the player stops seeing the city's actual current record (MarketPage.tsx:795 and CompsSheet.tsx:106 chart `econ.history`).

### 2. Running costs fall with scale in a district, for both sides
- One operating-cost rule in the shared income statement: management cost per foot falls with the feet an owner runs in that district.
- It must be sourced: an [S] management-fee or staffing schedule.

### 3. Concentration is priced by the lenders
- Lenders size and price a loan by how concentrated the borrower's book is in that district and class. This extends the existing single-borrower limit (`singleNameCap`, `nameLimit`).
- Both sides get the same quote. A firm's valuation picks it up through its loan, with no separate firm formula.

### 4. The leasing record belongs to whoever does the letting
- letRecord.ts moves from firms to letting teams. The player's lettings are measured against the market the same way and earn the same speed and rent edge.

### 5. People are staff, from one hiring pool
- Firm principals and the player's hires come from the same pool, with the same edge from their background (class or district).
- Succession at a firm means its people leaving. Both sides can hire them.

### 6. One investor model
- Firm funds (rivals.ts fund fields) and the player's fund (fund.ts) use the same rules:
  - investors price the money on the track record against its target;
  - closed-end funds have deadlines;
  - open-end investors withdraw after bad years.

### 7. The public record, both ways
- A firm card shows deeds, recorded mortgages and their maturities, a fund's announced term, and the realised track record.
- Firms read exactly those facts about the player and nothing more.

## Baseline (tools/firm-variety.mjs at step 0)

Seeds 12007, 4242, 73303, 550991 at months 36, 120 and 240, up to 120 buildings a sample. For every living firm whose box admits the building, its own number (`firmLimit`) at the appraisal.

- **Pooled:** the kind of money explains 98% of the spread between firms (from 91% to 99% across samples).
- **Same kind of money** (137 pairs): correlation 0.99, sd ln(A/B) 0.044, and the same plan in 100% of cases.
- **Different kinds of money** (782 pairs): correlation 0.76, and the same plan in 64% of cases.
- Three samples (4242 and 12007 at month 240, 73303 at month 36) show same-kind sd near 0.21; the rest sit at 0.007–0.037. The source of those three is not yet traced; the firm's edge (`letRecord`) is the first suspect.

Every later step reports these numbers again. The target is that the same-kind correlation falls and the same-plan share falls, while bidding discipline (buys above the firm's own number, 0.1% today) and valuation error (sd 0.248 against the appraisal's 0.250) hold.

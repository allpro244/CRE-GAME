# Clear screens: what is left (2026-12-22)

The work on "every screen easy to understand and correct" stopped here on the owner's word. The findings and their
fixes are in `SCREEN_FINDINGS.md`; what landed is on `main`. This branch, `claude/clear-all`, holds the rest.

## On this branch, not on main

Second-look fixes for screens whose first fixes are already on `main`: Deals, Portfolio, Leasing, Debt and Refinance,
the building file, the desk list, the start menu and the year's review. Type check, word check and all 19 pages open
clean. Three things to do before it lands:

1. Split it into small pull requests by screen, or land it whole; the files are already merged with `main`.
2. It changes three engine files (`month/appraise.rs`, `actions/valuereads.rs`, `tests/screen_reads.rs`: the steps of
   "Why this price" now add up to the appraisal). Run `cargo test`, `node tools/engine-rs.mjs --check` and one `conserve`.
3. Walk it once the way the desktop reads (page opened with `?iface=off`, answers from the native engine).

## Weakest screens

- **Every screen, desktop reading path.** The walks used a page whose engine answers at once. The desktop answers a
  moment later, with an empty value first; that is how the dead rent buttons were missed. A button that sends a value
  it reads from the engine at the click can have the same fault. Only the asking rent was checked and fixed.
- **Deals, selling a package:** "to you" leaves out the tenants' deposits ($298K too much on a $26.00M package).
- **House page:** still the old property page.
- **Map, Land and Vacancy colours:** no key.

## Small page fixes not made

- `file/Sale.tsx`: a signed sale waiting for approval still offers Counter, which the engine refuses.
- `YearReview.tsx`: the sold card says "Taxable gain -$3.31M" and "Added to your cash -$379K"; say loss and paid.
- `docket/Docket.tsx`: a sentence cut short ends in "to"; the Decline hover claims a figure no engine rule backs.
- `docket/build.ts`: "legal fee" leaves out the deposit paid back when a tenant gives up space.
- `desks.ts`: the Deals note counts building jobs, the badge does not; the Capital badge misses a line over its limit.
- `MiscPages.tsx`: Alert cards leaves out finished buildings and a large tenant leaving.
- `BanksDesk.tsx`: lender kinds and health words differ from City, Money.

## Engine figures that look wrong (reported, not changed)

- A lender's forced sale never ends, even after the loan is current again (`listings.rs`).
- A package sale's net leaves out deposits; its tax put off is worked on the net gain (`actions/portfolio.rs`).
- Bids from a firm that has failed stay on the list until you accept one.
- With cash below zero every letter is refused, even one that pays you.
- Buying a firm: later buildings are costed all cash and deposits are added to the need (`takeprivate.rs`).
- A tenant request's date in the news is one month later than the last month you can answer (`leasingmonth.rs`).
- The news says "listed under appraisal" when the price is over it (`maturities.rs`).
- Conversions always get the same lender at about 15.2%; the rate has no explanation on screen.
- Average pay differs between Town and Rankings (`households.rs`, `peers.rs`).
- A bank's limit for one borrower is reported as the building's value.
- "Month 7 of 6" in the firm stress text; NOI $152K against $155K for the same building; Tidewater's capital at 132.1%.

## The owner's to decide

The first-purchase hint row; land value in run-off appraisals; the opening land crash; the 15.45% construction rate
(explain or cap); the "+ $100M testing capital" button on Saves; the old house page; a base rate below zero.

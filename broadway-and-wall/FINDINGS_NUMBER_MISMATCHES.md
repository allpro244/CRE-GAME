# Numbers that do not match, December 2026

Work in progress. Report only: no game code was changed.

## Confirmed so far

1. **Apartments for sale are shown at market rent, not at what the tenants pay.** The page says "Apartment rent, in place" and always "+0%". The town's own lease register (`econ.flatRolls`) already holds the real, lower rents. NOI, cap rate and the lender's loan size use the wrong figure, and the owner's page corrects it one month after closing.
   - By hand: 12007/7, Jan 2000, 502 Hartwell St. Buy page: $14.74/sf, NOI $116K. Own page, Feb 2000: $13.44/sf, NOI $104K.
   - On the engine, month 0, three seeds: all 75 apartment listings are shown exactly at market. The middle one really pays 82%, 79% and 88% of what is shown.
2. **Leasing "Rent/yr" counts apartments at market rent.** $205K on Leasing, $181K on the building's page. `src/ui/panels/LeasingPage.tsx:101`.
3. **The income statement of a building you do not own has no "Reserves" line**, so apartment buildings do not add up. `src/ui/panels/AcquireDesk.tsx:215`.
4. **"One tenant has 100% of the leased space"** on a loan for a building where that tenant has 33%. `engine-rs/src/month/balloon.rs:95`.
5. **"Building 46/100" and "Building 35/100" on one page.** `src/ui/panels/file/PropertyFile.tsx:727` and `:1330`.

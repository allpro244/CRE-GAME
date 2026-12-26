# Do renovations pay, and why it looked as if they never did (26 December 2026)

FINDINGS_STRATEGIES.md found no full renovation worth its cost in 520 looks. This is why, what was cured, and what was not.

Measured on `00d41d3de` (with #2090) and this change, with `tools/renovation-looks.mjs`, on 204 buildings: five small towns bought in year 1 and again in year 7, and two Great City maps in year 1, all uses, built 1908 to 1984. The same buildings are bought several times over at their appraisal, emptied, and left as they stand, given only the parts the page says will pay, or renovated in full. All are then let by auto-lease and held for four years (three in Great City).

## 1. The short answer

- **The lighter works pay already, and nobody could see it.** 145 of 178 buildings given the parts the page now backs ended ahead of the same building left alone. In the first five towns the middle gain was $25.20 a foot, against $18.40 on the page.
- **An appraisal hides it, and that is not cured.** It already counts every job worth doing as done, with its bill paid, and buyers price a tired building the same way. Measured against that, the first 103 of them gain a middle of $0.90 a foot, and 54 pay. The seller gets the gain, not whoever does the work. Section 4.
- **A full renovation was the wrong thing.** It cost two to three times as much as new parts, and the building stayed as old as before, so it let for hardly more. That is cured. It pays on 51 of 194 buildings, most often shops, and best on a good site with a building nobody wants. By the page's figure it beats new parts on 1 of 220 buildings in Great City and none of 361 in small towns.

## 2. The sum, part by part

Costs are at a cost index of 1, about today's prices. A small town opens at 0.5 to 0.8 of that.

| Part of the sum | Game before | Game now | In life |
|---|---|---|---|
| New parts, a foot of floor | $16 (offices) to $43 (shops), only the parts worth doing | the same | Flats: $10,000 to over $40,000 each, about [$12 to $50 a foot](https://www.wealthmanagement.com/real-estate/how-to-implement-value-add-strategies-at-apartment-buildings-without-making-them-too-expensive) |
| Rent from new parts | flats +31%, shops +28%, offices +18%, sheds +19% | the same | Flats at $40,000 to $50,000 each [+30% to 50%](https://www.wealthmanagement.com/real-estate/how-to-implement-value-add-strategies-at-apartment-buildings-without-making-them-too-expensive). Offices [+22%](https://www.jll.com/en-us/insights/strategic-office-retrofitting-stockholm) (Stockholm, JLL), [+4%](https://www.cbre.com/insights/viewpoints/green-is-good-the-endurance-of-the-rent-premium-in-leed-certified-us-office-buildings) for a major renovation over all US offices (CBRE), [+5%](https://www.tandfonline.com/doi/full/10.1080/08965803.2024.2372963) (Tokyo) |
| Rent added a year over the bill | flats 21%, shops 18%, offices 28%, sheds 10% | the same | Owners of flats ask for [10% to 30%](https://rebusinessonline.com/how-to-ensure-that-expensive-multifamily-renovations-pay-off/) |
| Full renovation, a foot | office $210, flats $165, shops $150, sheds $90, whatever the building. No source | office $264, flats $235, shops $227, sheds $118, by the building's own height and size | [73%](https://www.chfa.org/assets/1/6/2016_ConstnGuidelines-ConstnCost.pdf) of building new (Connecticut), [55% to 81%](https://www.emeraldinsight.com/insight/content/doi/10.1108/ss.2000.11018dae.002) (Britain). The game is now at 73% |
| Months empty | 6 for every building. No source | 8 to 16, by use and height | [4 to 8 for a middling office, 8 to 14 or more for a big one](https://www.blockrenovation.com/guides/interior-renovations-process-timelines-commercial) |
| Age after it | as old as before | 37% of its years, the share the bones are of a building | An assessor averages the [ages of the shares](https://propertytax.dor.wa.gov/sites/default/files/2023-07/EffectiveAgewithAddition.pdf) |
| Rent from a full renovation | about the same as new parts | flats +39%, shops +33%, offices +32%, sheds +42% | Manhattan offices renovated since 2018 [+27%](https://www.globest.com/amp/2025/11/24/manhattan-class-b-office-renovations-could-spike-once-financing-becomes-favorable/) (Avison Young) |
| Time to let afterwards | 1 to 2 months from done | the same | Not checked |
| What an appraiser takes off for work not yet done | the bill | the bill | The bill, the costs of holding and selling, and [a profit for the person doing it](https://www.mckissock.com/blog/appraisal/what-about-those-fixer-uppers-insights-from-a-seasoned-appraiser/) |

The figures from life are read from search extracts and one-off reports, not full papers. Those for rent are the weakest: each study means something else by a renovation.

The bill for a full renovation went up, not down. Real ones do cost most of a new building. What was missing was what they buy.

## 3. It depends on the building

What was left a foot against the building left alone, by the page before the work and as it turned out. Great City, bought in year 1.

| Building | Price a foot | New parts: page, then | Full: page, then |
|---|---|---|---|
| Shops, 1913, good site | $513 | $185, $328 | $110, $162 |
| Shops, 1928, poor site | $203 | $61, $130 | -$37, -$51 |
| Flats, 1912, poor site | $96 | $20, $33 | -$48, -$20 |
| Offices, 1974, good site, sound | $254 | $4, $2 | -$134, not allowed |
| Offices, 1934, middling site | $94 | $11, $33 | -$127, -$27 |
| Shed, 1966 | $145 | $2, $17 | -$49, -$31 |

- The best full renovation looked at: a shop of 1896 on a good corner in Great City, bought for $4.88M. By the page it leaves $2.48M on a bill of $1.19M.
- Of single parts, a lobby or a roof pays on most buildings, new systems on most but not on sheds, and a facade on hardly any.
- The page is on the low side for full renovations. They lost a middle of $16 a foot in the first five towns where it said $49.

## 4. What is still wrong

1. **The appraisal leaves nothing for whoever does the work.** Conversions and new buildings in the game leave the doer 17% on cost (`DEV_MARGIN`); works on a standing building leave none. With that 17% taken off, tried on a scratch copy of the code before #2090 and not in this change, opening asking prices of buildings fall about 1.2% (0.8% to 1.7% over seven maps, single buildings up to 8.6%) and firms' books about 1%. Openings were to stay as they are, so it waits for a decision.
2. **Competitors never weigh a full renovation,** only new parts. They price those as the page does.
3. **One job at a time.** Four parts take 18 months where an owner would do them together in six. Offices, shops and sheds held empty for them did worse than those let meanwhile.
4. An empty building under renovation pays $1.20 a foot a year for everything, whatever it is worth. No source.

## 5. The "fix up" strategy, played again

Ten small towns from $10M over 20 years, one game a town on each side, before #2090. The old script looked only at full renovations and found none. The new one does any works the page says leave something, a part or in full.

| | Before | Now |
|---|---|---|
| Fix up, let again, keep: the middle game, year 20 | $24.6M | $22.3M |
| Works done a game | none | 24 to 105 parts; 2 full renovations in ten games |

It ended ahead in 4 of 10 towns, which could be luck (43%). So fixing up is no better a plan than before, for the reason in section 4: the buildings were bought at a price that had the gain in it.

## Run it again

`node tools/renovation-looks.mjs <market seed> <map seed> [size] [month bought] [buildings] [months held]`, one line of JSON a building. `LET=1` lets space while the works run. `ARMS=left,said,gut` leaves out the run that replaces all four parts whatever the page says.

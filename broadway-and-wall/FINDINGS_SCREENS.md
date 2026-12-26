# Every screen, looked at

26 December 2026. About 130 different screens, tabs, cards, desks and dialogs, in 961 pictures at 1280x720, 1920x1080 and full length. Fixed in #2082, #2084 and the PR that adds this file. No result and no save changes. Engine faults are in `TODO.md`, "Every screen looked at".

Games: a hamlet and a small town at years 2 to 25, a Great City at years 2 to 7, three failing firms (cash below zero, foreclosure, bankrupt), a firm with a fund, half-built lots. All reached on the real page in Chromium with the native engine behind it. Some money cards, exits and the goal card were put up by hand, because no game reached them.

## The ten worst, all fixed

1. **A menu for the wrong building.** Portfolio's Actions list stayed open over the next page after a digit key or Back: "Pay off, $1.86M" for 112 Mill St, on 95 Front St's page.
2. **Two bills for one loan.** Capital's "Next 3 years" used the largest loan on offer, Lenders the renewal that will happen. Both use the renewal: $602K on 156 Kiln St.
3. **A building under construction worth $947K on its page and $1.22M on Portfolio.** Both $1.22M now.
4. **A half-built lot called a bare lot,** "far above" an appraisal of the land alone. It says "Half-built, 94% complete" now.
5. **City land index down 14% on Market and up 97% on City.** The first month was a bad base. Both say the same now.
6. **Convert was a 150 pixel box** over empty space on a 1280x720 screen, and offered choices on a building that can never be converted.
7. **First loan test "January" on Capital, "December" on the building.** December.
8. **No IRR on a building held 13 years or more.** The page works it out.
9. **Bankruptcy:** messages covered the card, and the sale's figures did not add up. "Tax and selling costs" has its own line.
10. **Chart labels struck out by their own lines,** and unreadable in the dark theme.

Smaller: a land sale with a lot of 0 sf, "DSCR near minimum" on a loan below it, "-0.85x" beside "below 0x", "1 jobs", "−$0", cut addresses on the Build desk, a red screen for a new central bank chair, and "Fed chair" beside "central bank chair".

The words from #2080 on the Build, mezzanine, portfolio loan and lender screens were looked at. They fit and read well. The extension with a lender willing to grant one did not come up.

## Left

- **Not seen:** the Windows app, the 3D map and the drawings in the building and Build viewers (they said "Loading"), walking, a mezzanine loan held, a loan extension, a ground lease signed or in default, loans bought, a package bid, a takeover past its price.

Mended since:
- A firm's net worth twice, 0.5% apart: the lower one is the take private desk's, on today's appraisals and not January's. It says so.
- Friends and local money 2% apart: one table counted what your firm's size draws and the other did not. Both do.
- "Your part on top" and "Your own money": one line at the largest fund, and the figure for your size below it.
- Tenant bankruptcy says who went dark once. New messages only.
- Completion cards give the feet the page gives.

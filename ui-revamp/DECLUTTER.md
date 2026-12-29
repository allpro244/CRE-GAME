# Declutter: what a page may show at once

The owner, 28 December 2026: "a lot of the UI pages feel overwhelming to look at." The words were cut already
(`CLEANUP_PLAN.md`, `STYLE_GUIDE.md`). What overwhelms now is everything at one weight, all at once.

**The test: open the page as someone who has never seen it. What would you do next, and is that the first thing you see?**

1. **A page answers one question.** Its top is at most four figures, large, then the thing you act on. The rest is
   smaller and below, or one click away.
2. **A table opens with at most 8 columns**, the ones the decision needs. The others are in its Columns menu, which the
   game remembers. They still sort and filter.
3. **At most two levels of tabs.** Rare controls and on/off switches go in one menu.
4. **One warning on a row or card:** the worst, then "+2". A warning on most rows is not one: it goes in its own place, once.
5. **Red is money being lost or a limit broken. Amber is close to it. The rest is plain.** A minus sign, a price over
   appraisal or a C tenant is not red by itself.
6. **Space and size group things before boxes and lines do.** One box deep, never a card in a card. Large figures in short
   form (`$9.8K`), exact on hover. Offers and bids stay in full.
7. **Nothing leaves the game.** What moves is within one click, and the pull request says where it went. Never hide what
   costs the player money if missed: a loan failing its test, cash running out, a closing date, an answer waiting.
8. **As before:** dark and light, 1920x1080 and 1280x720, keyboard, Escape.

Don't trade clutter for clicks on what is used every month. Count the figures, buttons and columns in the first screen
before and after, and aim for about half.

## The shared pieces (`broadway-and-wall/src/ui/kit/`, styles in `plain.css`)

| Piece | Use |
|---|---|
| `KeyFigures` | The top of a page. Four at most: a fifth is not drawn. `exact` is the hover, `onClick` the page behind it |
| `useColumns(table, choices)`, `ColumnsMenu` | Which columns show, kept under `bw:cols:<table>`. `off: true` is not shown until picked |
| `OneWarning` | The worst of a list, then "+2", which opens the rest. Red ones come first |
| `Fold line` (`src/ui/Fold.tsx`) | One line in a card that opens, with what is in it said on the line. Remembered |
| `Menu` | One button with a list. `quiet` for one on every row; `tick` for switches |

`panels/PortfolioPage.tsx` uses all four.

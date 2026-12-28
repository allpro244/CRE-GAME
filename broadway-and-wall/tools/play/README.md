# Play the real page from the command line

The page a player sees runs in a Chromium of your own, with the game's own native engine behind it. You get its text, screenshots and clicks. 24 agents played the game this way for `FINDINGS_MANY_PLAYERS.md`.

Build once, and again after a change to `src/` (`page`) or `engine-rs/` (`engine`):

```
bash broadway-and-wall/tools/play/setup.sh          # both; or: setup.sh page, setup.sh engine
```

Then, from the repo root (set `P` in every shell call, variables do not last):

```
P="node broadway-and-wall/tools/play/bw.mjs <any name of yours>"
$P open market=5150          opens the browser (add size=1280x720 for a small window). market= pins the market seed
$P look                      the page's text, with a number on everything you can click
                             [12: Text] is a button or link; "off" disabled, "*" chosen, "covered" a card is on top, "scroll" further down
                             [31 input text Price="..."] is a box with what is in it
$P look all                  the whole text when look was cut short        $P look ".some-css"   only that part
$P click 12     $P click "Close"     by number from the last look (numbers change after every click), or by its words
$P tap 12                    click, then look
$P type 31 850000            clears a box and types; a slider takes a value too
$P pick 39 "8%"              chooses in a drop-down
$P hover 35                  what shows when the mouse rests there
$P key t     $P clickxy 400 300     $P scroll ".css" 600     $P size 1280x720
$P months 6                  presses Advance up to 6 times, and stops if a card opens
$P shot name                 a picture; open it and look at it
$P save name     $P load <file>      the game's own export and import (.json or .json.gz). Start any Hamlet before load
$P errors                    what the page or the engine complained about (also shown after any command)
$P peek "<js>"               reads the game's state: s is the store, g is s.game. To check a figure, never to play
$P quit                      closes the browser. Always, at the end
```

Everything is written to `broadway-and-wall/tools/out/play/<name>/`, which git ignores.

**Start a game:** open, click the size ("Hamlet", "Town", "Great City"), choose the settings, type the map seed in the Seed box, click "Break ground", wait (Great City takes longest), look. "Town" also matches "Young town": click by number if unsure. Never Manhattan.

**Repeat a finding:** take its map seed, market seed and steps from `docs/many-players/FINDINGS_DETAIL.md`, or load its saved game from `docs/many-players/saves/`. A change that moves the town plays the same seeds differently, so a seed's month 30 may not hold the case any more: look for the same case, not the same address.

**The clock:** Advance is a month, "1 yr" a year, "Next decision" runs until something needs you. Month 0 is January 2000.

**Not shown here:** the 3D city (blank), its camera and colours, Windows, and speed. A 404 for `engine-rs-typed` is this setup, not the game.

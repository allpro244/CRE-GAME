# Three directions for the look

What stands behind the pictures: colors, type, icons, panels, motion, sound, every source with its license, and what is hard to build. The pictures and the choice are in [FINDINGS_STUDIO_LOOK.md](../../FINDINGS_STUDIO_LOOK.md). All three draw today's game in January 2020 with its real figures, over real pictures from our own engine. Every font, icon and sound named here may be used in a game that is sold; the few licenses that were read only in a search result say so and must be opened before use. Nobody has heard any of the sounds.

# Late Edition (picked)

The town's daily paper is named Broadway & Wall, your firm is its news, and the living town always stands beside the page in full light.

Pictures: [mockups/c_late_edition](mockups/c_late_edition)

## Late Edition: the idea in three rules

1. **Page** (light and flat) is what the paper prints about you: a building's page, the Market pages, a clipping, the front page. You read it.
2. **Ink** (dark and flat) is what you steer with: the top bar, the menu, map colors, a building's card, Needs you. It waits, and it has the buttons.
3. **The town** is the photograph. It is never covered for show, never painted, never darkened.

## Late Edition: where the paper is in an ordinary week

- **The top bar is the masthead.** The name in the headline face, the date beside it, then your figures. It is on every screen, the same words as on the title and the front page.
- **Every page has a headline line** under its name that says what is new: "Rents run 17% below market. 6 of 60 apartments are empty". On Market: "81 School St asks 21% under its appraisal". On a building for sale: "6 other buyers are after it". They come from fixed forms with real figures.
- **News of you is a clipping** with a red or green head.
- **A finished tower is the front page.**

## Late Edition: colors

Each has one meaning on all pages. Light theme first, dark theme and ink panels second.

| Color | Hex | Meaning |
|---|---|---|
| Ink | `#1A2230` | Words on a page, and every panel that waits |
| Page | `#F7F7F5`, dark `#1F2733` | What the paper prints |
| Second ink | `#565F6D`, dark `#A9B1BD` | Names of figures |
| Hairline | `#DCDEDF`, dark `#374151` | Lines in a table |
| Blue | `#1D5A96`, dark `#8DBDEC` | Links, and what you chose |
| Gold | `#E0A82E` | Yours |
| Green | `#157347`, dark `#6FCF9C` | Gained, signed |
| Red | `#B3261E`, dark `#F28B82` | Lost, or a limit broken |

- The outline in the town means "chosen", 3 px with a dark line on both sides. Its color says whose: gold if yours, blue if not.
- Gold is never a gain. No figure is ever set in gold: it is only your flag and your outline.
- A red or green head tops everything that was lost, broken or gained. On a light clipping it is news and leaves by itself. In the ink panel it waits. The blue grey head there is an offer to answer.
- Small text is 4.7 to 1 or better in every pair measured. The name on the title is 3.8 to 1 at its worst spot, at 252 px.

## Late Edition: type

Two faces. The logo is one of them.
- **Source Serif 4**, 600, upright: the name, headlines, list heads. 136 on the front page, 60 for a page (46 on Market, above its table), 32 to 36 for a card, 23 for a list, 27 in the top bar. Weight 400 at 21 for the one line under a headline.
- **Public Sans**, figures all one width: every figure, label and button. 52 for the one main figure, 16 for rows, 14 for small labels.
- One headline and one large figure a page. No italics, no capitals for show.

## Late Edition: icons and marks

- **Logo:** the name in the headline face. Short form: the & of the name with one tower standing in front of it, as on the title. It reads at 32 px.
- **Desks:** Phosphor, filled, always with their word. A seventh, Game, holds saves, settings, the primer and photo.
- **Firm:** a square flag with its letter. **Lender:** a round seal. **Tenant:** a shop front with an awning for a shop, a door plate for an office, a saw-tooth roof for a workshop. Told apart by shape, not color. Only your own flag has color. They stand wherever the name matters: cards, news, Needs you, tenants, lender.

## Late Edition: panels

Flat color, corners of 3 px, no shadow, no border, no texture. A page has one hairline between its two halves. Tables have hairlines between rows. One solid button a decision; the others sit on a flat shade one step off the page, with no line. Hover and press are further steps of the same shade, keyboard focus puts a blue ring round them. The menu ends under its last word, so the town runs on below it. On a page, the open desk takes the page's color and joins it.

## Late Edition: motion

| What | From | Time |
|---|---|---|
| Page opens | Slides 24 px from the menu, the town stays still | 160 ms |
| Page closes | The same way back | 120 ms |
| Town goes to a building | The camera flies from the view it had | 900 ms, or a cut if you press again |
| Outline round a building | Runs round once, thick, then settles at 3 px | 180 ms, 400 ms when it turns gold |
| Your flag before a name | Grows from its left edge | 160 ms |
| Clipping arrives | Slides in from the right edge | 200 ms |
| Clipping leaves | Fades | 150 ms, after 7 s (green) or 10 s (red) |
| Line at its foot | Runs out from right to left | 7 s or 10 s, holds on hover |
| Card of a building | Slides in from the right edge | 200 ms |
| Cash change | Lights up beside Cash at 18 px, green for income, white for a purchase, then turns grey at 15 px | 1.6 s |
| Panels before a replay | Fade | 120 ms |
| Replay of a site | The game's own Watch site camera, the date runs, your flag rides on the top floor | 6 s |
| Front page | Page drops from the top edge behind the tower, then the headline parts left and right of it | 700 ms, then 300 ms |
| Press on a button or row | Shade on the first frame | 0 ms |

Never moves: the top bar and every figure in it, the menu, map colors, any button, any table row, Needs you. A new line in Needs you is added at its foot, so nothing above it shifts. Nothing waits for a movement: a press ends it. With Windows set to less motion, all of it becomes a 100 ms fade.

## Late Edition: sound mood

A calm newsroom in the morning with the town outside the window.
- **Music:** small jazz group, piano, bass, brushes, vibraphone. No singing. Long rests in which only the town is heard.
- **Town:** street from close by, wind and far traffic from above, water at the shore, a site where you build.
- **Buttons:** soft, dry, short. No beeps.
- **Five cues:** lease signed, a pen stroke. Tenant left, a heavy door. Needs you, an old desk phone, once. Money in, an old till. Tower opens, a printing press starts and a small crowd claps. A deed is a page that turns.

## Late Edition: sources

| What | License | Link |
|---|---|---|
| Source Serif 4 | OFL 1.1 | https://github.com/adobe-fonts/source-serif |
| Public Sans | OFL 1.1 | https://github.com/uswds/public-sans |
| Phosphor icons | MIT | https://github.com/phosphor-icons/core |
| City and building pictures | The game's own | Taken in the game's own engine |
| Pen | CC0 | https://freesound.org/people/Froey_/sounds/818441/ |
| Heavy door | CC0 | https://freesound.org/people/kyles/sounds/406197/ |
| Desk phone | CC0 | https://freesound.org/people/mycompasstv/sounds/456433/ |
| Till | CC0 | https://freesound.org/people/clubmydia+/sounds/584168/ |
| Press room | CC0 | https://freesound.org/people/mr101986/sounds/94713/ |
| Small crowd claps | CC0 | https://freesound.org/people/Breviceps/sounds/462362/ |
| Page turn | CC0 | https://freesound.org/people/bbrocer/sounds/382651/ |
| Street | CC0 | https://freesound.org/people/quantumriver/sounds/552120/ |
| Rooftop | CC0 | https://freesound.org/people/SpliceSound/sounds/369891/ |
| Building site | CC0 | https://freesound.org/people/overmedium/sounds/660970/ |
| Water | CC0 | https://freesound.org/people/SoundsLikeYukon/sounds/758708/ |
| Button sounds, Kenney | CC0 | https://github.com/Calinou/kenney-interface-sounds |
| Music by Kevin MacLeod, until our own | CC BY 4.0, needs a line in Credits | https://incompetech.com/music/royalty-free/licenses/ |

No textures are used. The licenses of the press room and the page turn were read in search results, not on the sound's own page: open both pages before use.

## Late Edition: lines of STYLE_GUIDE.md it changes

| Line today | What it should say |
|---|---|
| "The interface should read like software a brokerage or REIT uses every day." | It should read like the property pages of a good daily paper, with a broker's figures. |
| "Color means gain, loss or warning." | Color means gain, loss, a limit broken, yours (gold) or chosen (blue). Nothing else. |
| "No ... oversized headings" | One large headline and one large figure a page. Everything else is 23 or smaller. |
| "One solid button per decision, the rest outlined." | One solid button per decision, the rest on a flat shade with no outline. |
| "One face, Inter" and five sizes | Source Serif 4 for headlines, Public Sans for figures and labels. Sizes 14, 16, 23, 32, 52, 60, and 136 on the front page. |
| "Lucide thin lines ... nowhere else" | Phosphor, filled, for the six desks. Marks for firms, lenders and tenants are letters in a flag, a seal and a shop front. |
| "Key figures ... four at most" | One large figure, then up to six in a plain list. |
| "A figure appears once per screen" | Same, but the chosen row on Market may repeat its figures at the side. |

## Late Edition: the three hardest things to build

1. **Buildings in front of type.** The town stays live under the page. The engine sends the outline of the tower on screen, and the page cuts that shape out of itself with a CSS `clip-path`. The camera must stand still while the front page is up, or the cut runs behind by a frame. The title needs the same for the few towers that stand in front of the name, sent once for each town.
2. **The town in a window beside the page.** The camera must place the chosen building in the free part of the screen, not in the middle, at any window size, in dark and light, without loading twice.
3. **Twenty rows with sharp small pictures of real buildings.** The engine must draw them ahead, keep them, and redraw one when its building changes, without a hitch while you scroll.

## Late Edition: at 1280x720

city, news, market, building and tower were drawn once at that size.
- **Top bar:** Net worth goes under More. The other four figures and all time buttons stay.
- **City:** nothing goes. The panels keep their size, so the town keeps 56 percent of the screen with a card open.
- **Needs you:** 300 px wide. The three buttons go to 14 px with 9 px beside the word, so all of them stay in the panel.
- **Front page:** the headline goes to 92 px, the name of the paper to 30 px, and the page ends at 268 px. "over the $26.91M it cost" stands under the green figure, not beside it. Nothing is left out.
- **Market:** rows 34 px, 14 in view. The town at the side shrinks to 292 px. Columns moves under More filters, Map and the size go from the side. All eight columns and all four filters stay.
- **Building:** the shop's photograph goes first, then the chart gets lower. All figures, tenants and dates stay. The town keeps 320 px with the tower whole.

## Late Edition: what could go wrong

- With the town cut off, a page could be a good news website. The town at the side is what makes it a game, so hiding it may never be a setting.
- The lines under the names can go stale or wrong. Each needs a rule for when it is true, and silence is better than a weak one.
- Long headlines. "Hawthorn Newswire leaves for 220 Bowery Ave" already takes two lines. Each headline needs a short form.
- A front page for every small thing would wear out. Keep it for a finished tower, a top five tower, a goal and the first building.
- The name on the title needs fairly light water behind it and towers that reach it. Each town needs its own fixed camera for the title.
- The outline of a building must follow the real edge from the engine. A loose one looks cheap at once.
- Full light photographs beside a dark page are bright. The dark theme may need the town's own evening light, which is the game's choice, not the page's.

# The Corner

every place in the city has its name on a street sign, and the sign turns yellow the day the place is yours.

Pictures: [mockups/a_corner](mockups/a_corner)

## The Corner: four ideas that carry it

1. **The humpback sign.** For part of the last century New York hung navy enamel signs with a raised middle and the crossing street in the hump. It is the logo and it is the name of every place: number and street in the body, district in the hump. The plate is the head of a building's card and the title of its page.
2. **Blue is a name, yellow is yours.** The same plate, two colors. You buy the building and the sign turns.
3. **Stop or drive on.** What waits for you is a white board with a stop sign, at the left. It stays. What is only news is a dark card with a green or red head, at the top right. It leaves by itself. Side, shape, color and light all say the same thing.
4. **Time is the ONE WAY sign.** Advance is a white arrow. It is the only button with that shape. The solid arrow of that sign is the only arrow in the game.

## The Corner: colors

| Color | Hex | The one meaning |
|---|---|---|
| Yellow | #F7C325 | Yours: plate, outline, map mark, your firm's flag, your saved game |
| Enamel blue | #1B3270 | A name that is not yours. The game's own name too |
| Green | fill #0B7A50, words #63D097 on dark, #04714A on light | Gain, lease signed |
| Red | fill #B9291F, words #FF9285 on dark, #B9291F on light | Loss, tenant left, limit broken |
| Orange | #E8772E | Being built |
| White | #FFFFFF | Your turn: a board that waits, the main button, the outline of what you chose. On a light page the main button is black, #1D2125 |
| Asphalt | #22262A frame, #2A2F34 dark page, #F6F7F6 light page | The ground. No meaning |

- Yellow is never a button, but for Continue on the title, which is your own saved game.
- A chart has a pale grey fill (#E9EBEA light, #363C42 dark) and a black or white line. No color in a chart but red for a loss.
- Flags, awnings and shields use six muted colors picked by the name: teal #3F7A77, blue #2F6187, wine #8A3444, brown #7A5C3E, slate #55626D, olive #66702F. They say who, never good or bad, and they stay under 36 px.
- Every word is at least 4.5 to 1 on what it stands on, grey ones, blocked buttons and the chosen row too. Checked by script.

## The Corner: type

- **Overpass** for every word and figure, 500 and 700. It is drawn after Highway Gothic, the letters of the American road sign. So plates and tables speak with one voice and there is one font to load. Figures are all one width.
- Plates are the same face in 700 capitals, a little wider set.
- Sizes: 13 label, 15 read and press, 18 block title, 28 page title, 44 lead figure. Boards and cards over the city also use 14 and 16. Plates have their own size, never under 13 px. The one figure at 54 px is in tower.

## The Corner: icons

Phosphor, filled, 24 px, always with the word: Portfolio buildings, Leasing key, Deals handshake, Market tag, Capital bank, City map. Caret and X from the same set. The arrow is my own solid one, 13 px high, 20 px in Continue.

**Marks, always before the name:** firms fly a swallowtail flag with a letter, lenders have a route shield with a letter, shops an awning, offices a door plate, works a saw-tooth roof. Apartments have a plain door without letters. They are made by code from the name and the kind, so each of hundreds of tenants has one and keeps it. Nobody draws them.

## The Corner: panels

- One flat color, 6 px corners for what lies over the city, 4 px for buttons, no corner for pages. No edge line, no shadow, no glow, no blur, no see-through.
- Boxes are one deep. Inside there is only space. A table has no lines between its rows; the chosen row is a flat grey.
- One plate per card and one large plate per page. **A table has no plates.** The small flat plate (22 px, no rim) is only for the address on a board or a news card.
- Poles and bolts are in two pictures only, the title and the finished tower.
- The light theme changes the page. The menu and the top bar stay asphalt in both, so the frame never flips.
- **Dates ahead** is one dark line with the years and a white plate for each date, 74 px high.

## The Corner: motion

| What | How | Time |
|---|---|---|
| A page opens | Slides in 24 px from the menu side at full strength; the camera moves the building into the window at the right | 160 ms, camera 450 ms |
| News comes | Drops 18 px from under the top bar | 200 ms |
| News waits | **The line at its foot shrinks from full width to nothing.** The pointer on the card holds it | green 7 s, red 10 s |
| News leaves | Goes back up under the bar | 160 ms |
| Something needs you | The board slides in from the menu side, then never moves | 200 ms |
| You sign | The octagon turns green and says Signed, then the board leaves to the left | 120 ms, holds 700 ms, 160 ms |
| You buy | The blue plate turns over on its long side and is yellow | 320 ms |
| Advance | The arrow moves 4 px on the press and comes back when the month is done | 80 ms |
| Tower finished | Camera comes close, the frame slides away, the pole rises, the plate swings on, the figure counts up | 2.4 s in all; a click ends it at once |
| Cash | "+$66K" beside it | 1.6 s |

**Never moves:** figures in a table, a button, the menu, the top bar, the map colors, a board that waits. Nothing pulses or blinks. With "reduce motion" on, things change without moving.
If a page is open, news stands over the city window at the right, never over the page.

## The Corner: sound

**Mood:** a side street on a clear morning, heard from a few floors up. Dry, close and small. Metal, not chimes.
- **Music:** upright bass, brushes, a little piano or vibraphone, medium slow, with long rests between pieces.
- **City:** low traffic and voices, louder as the camera comes down.
- **Buttons:** one small dry click. Advance is a heavier one, like a signal box.
- **Five cues:** (1) lease signed: two taps of a bolt going home; (2) tenant left: a door lock shutting; (3) needs you: one knock on a metal post; (4) loan at risk: one short car horn a block away, once when it is new and never again; (5) tower finished: plate swung on, two bolts, then the bass comes in.

At most one cue a month. The worst one wins.

## The Corner: everything used, with its license

| What | License | Link |
|---|---|---|
| Overpass | SIL OFL 1.1 | https://github.com/RedHatOfficial/Overpass |
| Phosphor icons | MIT | https://github.com/phosphor-icons/core |
| City and building pictures | The game's own | Taken in the game's own engine |
| New York Street Ambience, lazymonk (city) | CC0 | https://freesound.org/people/lazymonk/sounds/214319/ |
| Metal slide, clunk and clink, Alexbuk (bolts, plate) | CC0 | https://freesound.org/people/Alexbuk/sounds/391794/ |
| metal_clank, vibe_crc (knock on a post) | CC0 | https://freesound.org/people/vibe_crc/sounds/59317/ |
| Metal Click, Sheyvan (lock, Advance) | CC0 | https://freesound.org/people/Sheyvan/sounds/475195/ |
| car horn, keweldog (loan at risk) | CC0 | https://freesound.org/people/keweldog/sounds/182474/ |
| Interface Sounds, Kenney (button click) | CC0, read in a search result: the page itself refused me | https://kenney.nl/assets/interface-sounds |
| GameAudioGDC bundles, Sonniss (spare) | Own free license: may be sold in a game, not alone, not for training AI | https://sonniss.com/gdc-bundle-license/ |
| Music, Kevin MacLeod | CC BY 4.0, needs a line on the Credits screen | https://incompetech.com/music/royalty-free/faq.html |

No texture is used. Plates, marks, octagon and arrows are plain shapes made by code in this folder.
I did not hear any of these sounds or choose single pieces of music: they were picked by description and license. Someone has to listen.
Looked at only, nothing copied: https://en.wikipedia.org/wiki/Street_signs_in_New_York_City , https://forgotten-ny.com/?p=52716 , https://www.pentagram.com/work/new-york-city-parking-signs/story .

## The Corner: where today's buttons went

| Today | Here | Clicks |
|---|---|---|
| Back, left of the date | Left of the X on every page. Not on the city, where there is nothing to go back to | Same |
| More, top bar | Same place, after the five figures | Same |
| Rank, base rate and the other top figures | Under More | One more to read them. |
| Camera angle, Walk | At the right end of the map bar | Same |
| Stats, Mine, Names | Map bar, white and underlined when on, grey when off | Same |
| Income, Leasing, Rents, Loan, Manage on a building | The figure itself is the button: NOI opens Income, Occupancy opens Leasing, Rent opens Rents, Debt opens Loan. It is underlined under the pointer. Manage is under More | Same, but Manage is one more |
| Star on a market row | Shown on the row under the pointer, and always on a starred row | Same |
| Map | The City desk | Same |
| Narrow | Gone. The menu has one width and always shows its words | None |

## The Corner: lines of STYLE_GUIDE.md it changes

| Line today | What it should say |
|---|---|
| "The interface should read like software a brokerage or REIT uses every day." | "Tables and forms read like software a brokerage uses every day. Names, notices and big moments read like the city's own street signs." |
| Look 2: "Color means gain, loss or warning." | "One meaning per color: yellow is yours, blue is a name that is not yours, green is gain, red is loss or a broken limit, orange is being built, white is your turn." |
| Look 3: "No ... decorative glyphs, oversized headings" | Add: "A building's name on its plate is not a heading. One plate per card or page, none in a table. Counts of what waits stand in a stop sign." |
| Look 4 and Type: "One face, Inter", five sizes 12, 14, 16, 20, 24, weights 400 and 600 | "One face, Overpass, 500 and 700: 13, 15, 18, 28, 44; 14 and 16 on boards and cards over the city." |
| Icons: "Lucide thin lines", "never drawn or taken from another set" | "Phosphor, filled, always with its word, on the six desks. Caret and X from the same set. The arrow is the solid sign arrow." |
| Icons: three places only | Add: "Firms, lenders and tenants have a mark: a flag, a shield, an awning, a door plate or a saw-tooth roof. It stands before the name, never in place of it." |
| Spacing: "One corner, `--radius`" | "6 px over the city, 4 px on buttons, none on a page." |
| Spacing: "A line is 1 px" | "Space parts groups. A line stands only under a field, in a chart and, 3 px, under the chosen tab." |

Kept: tables over cards, no card in a card, one solid button per decision, numbers right, no gradients, glows, side stripes or pills, sentence case, no dashes. Offers in tables stay in full dollars.

## The Corner: hardest to build

1. **The page beside the live city.** Godot has to put the chosen building in the middle of the 680 px window, not of the screen (shift the camera's frustum, not its aim), and move there while React slides the page in. When the page follows a table row, the camera must wait about 150 ms so that arrow keys do not make it jump from building to building.
2. **Outline by building.** A clean line round only what can be seen of one building, behind others, on every graphics card, needs an id per building in the shader. CSS cannot do it: the city is behind the page. The lift must never burn out a white facade.
3. **Plates for any name.** "513 Court St" and "181 Commonwealth Ave" need the same sign at different widths, with a rim of even width round the hump. That is one small piece that measures the words (one small script). Long names squeeze their tracking first, then the letters get smaller, and they never wrap.

## The Corner: at 1280x720

I drew city and market once at that size. The city stays 69.6 percent free with the card open, measured. The menu is 80 px. What gives way, in this order:
1. **With a card open, the boards at the left fold to their stop signs**, 64 px wide, still in view. The pointer on one opens it. Without a card they are full size.
2. Cash flow and Next due go under More.
3. The card is 300 px wide.
4. The map bar goes to 13 px and all its words still fit.
5. The market shows 14 rows. Size and Rent leave the table for Columns, the cap rate field goes under More filters, and the city window is 340 px with the plate, the price and Open listing. Cash to close, cap rate and other buyers are then on the listing only.

## The Corner: what could go wrong

- **Signs everywhere.** The first new screen that puts a plate on a heading starts the rot. Only the name of a place gets a plate.
- **Clean can turn into plain.** Cover the plate, the marks and the stop signs, and the light page is a tidy finance page. Those four things must survive every later cut.
- **Yellow buildings.** On a map with 60 yellow marks, yellow stops being special. Show marks at the roof, outline only the chosen one.
- **Two yellows in a busy news column.** Your building's plates sit on nearly every notice, because news is mostly about your buildings. With more than three cards it gets loud. At most three show; the rest are under "18 notices".
- **White boards over a pale town.** On pale stone the white board has less edge than on dark roofs. Its stop sign and black words carry it.
- **Chosen building in shade.** The lift helps little on black glass. There the outline does all the work.
- **Dark and serious.** Asphalt and white is a sober look. The warmth has to come from the city, the yellow and the sound.
- **The hump at tiny sizes.** Under 64 px wide the logo drops the hump and says B&W.
- **The red news card** has no plate and no rent, because our notes do not say which building Hawthorn Newswire left. In the game it should have both.

# The Lobby

You run your firm from the lobby of a New York office building: a directory board at your left hand, a floor dial that counts the months, a key tag for every building you own, and the real city in full daylight behind it all.

Pictures: [mockups/b_lobby](mockups/b_lobby)

## The Lobby: what the idea is, and what is not

The idea sits in shape, wording and place. Nothing imitates a material: every surface is one flat color, no texture file ships.
- **Floor dial.** Half circle, 12 month letters, one hand. It hangs from the middle of the top bar, 184 by 92 px. Months gone by are white, months to come grey. The logo is the same dial, hung over the town on the title screen, its hand on the month of the saved game. When a tower is finished the dial grows and comes down, and its letters turn into floors, L to 25.
- **Directory board.** The menu lists six desks, number first, as a lobby board does; the number is the hotkey. A building's page has the building's own directory: floor, name, size, rent, lease end, white letters on black. Its apartments are windows: filled when let, outlined when empty.
- **Key tag.** A brass plate with two cut corners and a hole. Only what you own gets one. Rivals fly a flag.
- **City on both sides.** A page stands over the city. No wall behind the menu, no empty side field. The camera puts the page's building in the free part at the right.

## The Lobby: colors, one meaning each

| Color | Hex | Meaning |
|---|---|---|
| Brass | `#AE9459`, letters `#15171A` | Yours: firm plate, key tags, your building's line in a chart |
| White | `#F5F4F0`, on a light page turned round to `#1A2023` | Chosen: building, desk, tab, row, main button. Also the letters on the boards |
| Green | `#1D6844`; words `#1A6340` on light, `#7FCDA0` on dark | Gain, lease signed |
| Red | `#A62C21`; words the same on light, `#F79C8D` on dark | Loss, tenant left, limit broken |
| Near black | `#1A2023` | Boards: bar, menu, cards, news. No meaning |
| Grey | `#8F989A`; labels `#51585B` on light, `#B6BCBC` on dark | Not yet, not now, and labels |
| Page | light `#F8F8F6`, dark `#121719` | The page. No meaning |

Stone, beige and blue are gone. The one accent is brass.
**Gain, loss and yours stay apart:** yours is a shape first (tag with a hole), gain and loss are a filled head with white words or a colored figure with its sign. No amber anywhere, so brass is never read as a warning. Marks of rivals, lenders and tenants use browns, slates, orange and rose, never the meaning colors. The logo's brass plate is the one brass thing that is not yours.
Smallest contrast of small text: 5.4 to 1.

## The Lobby: type

Archivo, one family, variable in width. No second face, also not in the logo.
| Size | Cut | Use |
|---|---|---|
| 13 | 500 | Labels, table heads. Nothing is smaller |
| 14, 15 | 500, 700 | Buttons, news, tables, the dial's months. Menu: 15, capitals |
| 16 | 500, 700 | A page's rows and tabs |
| 18 | 500, 700 | The directory, headings, top bar figures |
| 52 | 700 | One lead figure a page (32 on a card, 38 when a tower opens) |
| 21 to 32 | wide 125 percent, 700, capitals | A building's address on its plate, and nothing else |

Rows are in normal letters. Both lines of the logo are one width and one size.

## The Lobby: icons

Phosphor, filled, one color, always with the word: key, door, handshake, tag, bank, map; desk bell for Needs you.
**Marks:** the shape says who. Key tag = you. Flag with two letters = rival firm. Bank front with two letters = lender. Shop sign with one letter = tenant, in four shapes (disc for food, awning for shops, upright board for offices, octagon for garages and works). The color comes from the name, so a firm keeps its color for the whole game.

## The Lobby: panel style

Flat and square, 2 px corner on buttons and fields only. No frames. A soft shadow only where something stands on the city. Space does the work: 40 px page margin, 24 on a table page. A building's page leads with one value, five figures and one chart. The top bar shows five figures and More. Everything that can be pressed is a box with an edge.

## The Lobby: where news goes

- **Waits for you:** left, 12 px under the menu, white, with the bell and buttons. Stays until answered. The most urgent card is open, the others are one line and open where they stand. On a page all are one line. The last line says how many plain notices there are, so 3 and 17 add up to the 20 open items.
- **Leaves by itself:** top right, black with a green or red head. A line at the bottom runs out. No buttons.
- **Cash:** `+$66K` beside Cash, in space kept free for it, so no figure moves.
- **Middle:** stays empty. Only the answer to your own press.
- With a building card open, news stands left of the card.

## The Lobby: motion

| What | How | ms |
|---|---|---|
| Month passes | Hand steps one stop, that letter turns white. In January it swings back | 160 |
| Page opens | Slides out from behind the menu, camera moves the building into the free part | 180, camera 500 |
| Building chosen | White line at once, card slides in from the right | 140 |
| News card | Slides in from the right edge, leaves the same way | 160 |
| Needs you card | Opens downward in place | 140 |
| Lease signed, tenant left | Its row in the directory opens or closes | 200 |
| Tower finished | Panels leave, the dial comes down and grows, the hand climbs from L to 25, the key tag lands, the figure appears | 200, 240, 1400, 160, 160 |
| Button | Changes color on the press | 0 |

Things start at 85 percent opacity, never from nothing. Never moves: menu, top figures, time buttons, map bar, buttons in a card. With reduced motion on, everything is a cut and the dial jumps.

## The Lobby: sound

- **Music:** small piano or sax trio, brushes, slow. Long silences between tracks. Quieter when a page is open.
- **City:** daytime street far below, louder when the camera is low.
- **Buttons:** short dry click. Next month: one soft relay click with the hand.
- **Five cues:** Needs you = one desk bell. Lease signed = a few letters clicked into a board. Tenant left = letters dropped in a tray. Bought = a key put on a hook. Tower finished = the elevator arrives: doors, then the bell.

## The Lobby: sources

| What | License | Link |
|---|---|---|
| Archivo | SIL OFL 1.1 | https://github.com/Omnibus-Type/Archivo |
| Phosphor icons | MIT | https://github.com/phosphor-icons/core |
| City and building pictures | The game's own | Taken in the game's own engine |
| Bell (Needs you, tower), SamsterBirdies | CC0, read on its page | https://freesound.org/people/SamsterBirdies/sounds/486088/ |
| Elevator closing (tower), GilPS | CC0, read on its page | https://freesound.org/s/241762 |
| Interface Sounds (buttons, relay, letters), Kenney | CC0 per search result, page refused my reader | https://kenney.nl/assets/interface-sounds |
| 100 metal and wood sounds (key, letters in a tray) | CC0 per search result, page refused my reader | https://opengameart.org/content/100-cc0-metal-and-wood-sfx |
| City Ambiance (New York), knufds | CC BY 4.0, read on its page, needs credit | https://freesound.org/s/345948 |
| Sax and Piano, Maarten Schellekens | CC0 1.0, read on its page | https://freemusicarchive.org/music/maarten-schellekens/public-domain-1/sax-and-piano-free-track |
| Lazy Cat Groove (piano, bass, brushes), Sascha Ende | CC BY 4.0 per search result, page refused my reader, needs credit | https://ende.app/en/song/12194-lazy-cat-groove |

No texture is used. I have heard none of the sounds: choose by ear, and read the three unread licenses first. Studied, not copied: [Woolworth Building directory](https://www.1stdibs.com/furniture/building-garden/architectural-elements/woolworth-building-directory/id-f_286846), [floor dial of about 1912](https://www.urbanremainschicago.com/original-c-1912-original-surface-mount-cast-brass-interior-insurance-exchange-building-lobby-elevator-floor-indicator-medallion-with-original-pointing-arrow.html).

## The Lobby: lines of STYLE_GUIDE.md it changes

| Line today | Should say |
|---|---|
| "read like software a brokerage or REIT uses every day" | "Words read like a brokerage's. The look is the lobby of a New York office building, flat and clean." |
| Look 2: "Color means gain, loss or warning." | "Green gain, red loss or broken limit, brass yours, white chosen. Nothing else has color." |
| Look 4 and Type: Inter, five sizes, two weights | "Archivo. 13, 14, 15, 16, 18, 52. Weights 500, 600, 700. Wide capitals on a building's plate only." |
| Format: "Sentence case" | "Sentence case. Capitals on plates and in the menu." |
| Icons: Lucide thin lines, three places | "Phosphor filled. Six desks, the Needs you bell, search, X. Marks for firm, lender and tenant are shapes with letters." |
| Spacing: "One corner, `--radius`" | "Square. 2 px on buttons and inputs. The key tag has two cut corners." |
| Spacing: 24 at the sides of a page | "40 at the sides of a page, 24 on a table page." |
| Key figures: "four at most" | "One lead figure and five beside it." |

`Sounds.tsx` makes every sound in code. It should also be able to play a file.

## The Lobby: a window of 1280 by 720

Drawn once and looked at. **Cash flow and Open items leave the bar first** and go behind More; Needs you already counts the open items. The dial, the date, Next due and all four buttons stay, at the same place. Menu 236 wide instead of 280, buttons in a slip 5 px at the sides. The page then takes the whole width beside the menu and the town at the right goes.

## The Lobby: hardest to build

1. **The building beside the page.** Godot must place a building in the middle of the free part, not of the screen, at a size that fits, and move there as the page slides out.
2. **The white line round one building.** A clean outline of what can be seen of it, white 3 px on black, drawn by a shader each frame, same width near and far. The mockups use a drawn outline.
3. **The dial that hangs and grows.** One SVG over the bar and over the page. It must turn months into floors, grow to 340 px without a jump, and never take a click meant for the page under it.

## The Lobby: what could go wrong

- Near black boards over a bright city are a strong contrast. In a town in shadow the edge of a board gets weak; the soft shadow carries it.
- Brass on a light page is weak as a thin line (2.8 to 1). Charts need the 3 px line and the filled area.
- The dial shows the month, not the year. The date in words must stay beside it.
- The dial covers 28 px of the town in the middle of the top edge, always.
- White means three things that belong together: letters, chosen, main button. A page with many white buttons would blur that. One main button a card.
- Six figures lead a building. Return, WALT and history are one press away, as today. Players who watch them all will want that press remembered.
- "At risk" is red at left and "Moved out" is red at right. Place, white against black, and buttons tell them apart, not color.

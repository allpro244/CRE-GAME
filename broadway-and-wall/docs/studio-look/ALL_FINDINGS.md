# Every finding that survived, by root cause

The list behind [FINDINGS_STUDIO_LOOK.md](../../FINDINGS_STUDIO_LOOK.md). Played on commit 4489788, 31 December 2026. Ten playing agents wrote 100 findings on their own towns; two agents who had not played tried to prove each one wrong; 95 held. "The fix" is the checked one: where a skeptic corrected the player, the corrected fix stands here. File lines are as of that commit. #2246 has changed the lease offer card since, so read `modals.tsx` again before work on people3, people6 or motion5.

## Cause 1. The game has no front door

### first1: The first screen is a form, and never says the game's name

- **Where:** Launch, new player (GameSetup.tsx)
- **Steps:** Brand new profile, open the game. Any seed.
- **Picture:** [ours](evidence/first_1_launch.jpg). Done better: [Against the Storm: logo and three picture cards over a real town in the rain, Play first](https://interfaceingame.com/wp-content/uploads/against-the-storm/against-the-storm-main-menu.png)
- **Score sheet:** point and score 1 (1), 12 (1). **How loud, 1 to 5:** 5. **Job:** medium
- **Why a stranger notices:** 43 controls in six sections before a single picture of the city, and the words Broadway & Wall are not on the page. It reads as a settings page of a tool.
- **The fix:** src/ui/StartMenu.tsx: take firstTime out of `if (phase === "menu" && (setup || firstTime))`. Title page for everyone: one full city still behind, the name as a drawn picture (not set type), then one solid button New game, then Load, Settings, Quit (Quit only once wrapping6 is in). Use the present setup defaults, do not add a second set.
- **What the check found:** Same thing as wrapping2. It challenges the rule that new players go straight to setup, says so and brings proof. The fault is real. The fix goes too far in one place: a name typed at 112 px breaks the five sizes rule (24 is the top). Quit does not exist yet, it needs the message in wrapping6.

### wrapping2: A new player's first screen is a form without the game's name

- **Where:** New game setup at first start
- **Steps:** Start with no saves (bw.mjs wrapping open size=1920x1080). StartMenu.tsx sends a first time player straight to GameSetup.
- **Picture:** [ours](evidence/wrapping_first_screen.jpg). Done better: [Balatro (one developer): a huge logo and four buttons, Play the largest](https://assets.fontsinuse.com/static/use-media-items/248/247324/upto-700xauto/69b5f597/@2x/Balatro%20main%20screen.png)
- **Score sheet:** point and score 1 (1.5), 12 (1). **How loud, 1 to 5:** 5. **Job:** medium
- **Why a stranger notices:** They bought Broadway & Wall and the screen says New game, with 43 numbered controls. No name, no picture of the city, no moment to settle.
- **The fix:** src/ui/StartMenu.tsx: drop firstTime from the line `if (phase === "menu" && (setup || firstTime))` and show the title screen to everyone. Left column over a city picture: logo, then Continue (only if there is a game), New game, Load, Settings, Credits, Quit. For a new player New game is the one solid button. One extra click, once per start, not in a common job. This challenges the present rule that new players go straight to setup.

### wrapping3: There is no logo, and the title page is mostly empty blue

- **Where:** Start screen of a returning player, and loading
- **Steps:** Open with one save. Shared picture a shared still of this screen.
- **Picture:** [ours](evidence/wrapping_start_menu.jpg). Done better: [Against the Storm: a carved logo over a real settlement from the game, three big choices, Credits and version ](https://interfaceingame.com/wp-content/uploads/against-the-storm/against-the-storm-main-menu.png)
- **Score sheet:** point and score 12 (1), 2 (2), 1 (1.5). **How loud, 1 to 5:** 4. **Job:** medium
- **Why a stranger notices:** The name is typed in Inter at 24 px, the same size as any page heading. Under two small boxes about 70% of the screen is blank with a soft glow. No picture tells them this is a city game.
- **The fix:** 1) Have a person draw one logo. The mark is the corner lot from above: a dark square #16303f cut by two pale streets #f4ead2, Wall level, Broadway at a slant, the top right block gold #d9a648. The word mark is BROADWAY over & WALL in capitals like an enamel street sign. 2) Use it for the icon, splash, title (about 520 px wide), loading, and the menu top left (20 px mark). 3) src/index.css lines 1062 to 1076: replace the gradients and glows of .start with one full screen still of the Godot city, taken in photo mode, plain dark panel at the left. 4) Loading (Rising in StartMenu.tsx): keep the bars, put the setup page's own map behind them, large.

### first9: Start screens and game look like two different programs

- **Where:** Start screen with a save, setup, loading, then play
- **Steps:** Play a month, quit, open again. Then press Resume. Try the dark theme.
- **Picture:** [ours](evidence/first_10_returning.jpg). Done better: [Victoria 3: the carved panel, colors and lettering of the menu are the ones you see in play](https://i.ytimg.com/vi/1m0s736__dU/hq1.jpg)
- **Score sheet:** point and score 2 (1), 1 (1), 12 (2). **How loud, 1 to 5:** 4. **Job:** medium
- **Why a stranger notices:** Cream paper, brass and navy with four soft glows and a grid, then white and slate in play. The dark theme does not touch the start screens. A returning player sees two cards, a box that says 'No named saves', 'New game' in 12 px, and about 70% empty blue.
- **The fix:** index.css .start: remove the four radial glows, grid and vignette, and put the city still there. home.css: panels to var(--surface-1), text to var(--text), brass labels (#8a6420, #5a4214) to var(--text-2), Break ground and Resume to the game's own dark button. New game text to 16 px. Hide the Saves box when it is empty. Save a small picture of the player's city with each autosave and show it on the Continue card.

### wrapping6: There is no Quit, no pause menu and no way back to a title

- **Where:** In play
- **Steps:** New game, press Esc twice: nothing opens. The only ways out are the window's X or Alt+F4. New game at the bottom left asks End this game? and drops you on the setup form.
- **Picture:** [ours](evidence/wrapping_error_and_end_game.jpg). Done better: [Anno 1800: Esc gives Resume, Save, Load, Options, Title Screen, Save and Exit Game](https://interfaceingame.com/wp-content/uploads/anno-1800/anno-1800-game-paused.jpg)
- **Score sheet:** point and score 12 (1), 1 (1.5). **How loud, 1 to 5:** 4. **Job:** medium
- **Why a stranger notices:** Full screen with F11 there is no X to click. Everyone tries Esc first. Finding nothing, they kill the program and wonder if it saved.
- **The fix:** src/ui/RightPanel.tsx near line 80, last branch of the Escape handler: when no card, no page and no building is open, open the Menu card. Leave photo mode and walk mode alone. Quit writes the autosave, then sends {t:'quit'} to shell.gd, which calls get_tree().quit().
- **What the check found:** True: no Quit and no menu on Escape. The place is wrong: App.tsx line 82 is only the Escape of photo mode. The one that closes cards and pages is in RightPanel.tsx.

### first8: Loading looks like a build log and loses the map

- **Where:** Loading a new town
- **Steps:** Town, seed 4242, Break ground, about 12 s in.
- **Picture:** [ours](evidence/first_2_loading.jpg). Done better: [Anno 1800: a full painting, one tip, a small ship's wheel that turns](https://interfaceingame.com/wp-content/uploads/anno-1800/anno-1800-loading.jpg)
- **Score sheet:** point and score 1 (1). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** 'Lots Done, Market Done, City 19 of 19 changed blocks' in small text on an empty blue sheet. A new town has no 'changed blocks' for a player. The one picture from setup, the town's own map, is thrown away just when it could carry the wait.
- **The fix:** StartMenu.tsx, Rising: keep the three bars, drop the counts and 'changed blocks', put the setup page's own map behind, about 900 px wide, town name at 24 px.
- **What the check found:** True that the words mean nothing to a player and the map is thrown away. The three bars are honest progress and can stay. 48 px breaks the size rule. The second half is the same thing as wrapping3 point 4.

### art3: Dark theme leaves a blank button on the start screen

- **Where:** Start screen (Saves list) and setup page, dark theme
- **Steps:** Settings, Dark, then New game. Look at the Load button in the Saves list, then the Size and Parks choices on setup.
- **Picture:** [ours](evidence/art_dark_start_broken.jpg). Done better: [Anno 1800's first screen is one finished picture with nothing half themed on it](https://interfaceingame.com/wp-content/uploads/anno-1800/anno-1800-click-to-start.jpg)
- **Score sheet:** point and score 1 (1.5), 2 (1.5). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** A blank white button where Load should be looks broken. Chosen options wash out to pale blue with white words, and thin cream lines turn black.
- **The fix:** broadway-and-wall/src/ui/system/home.css: line 46 .hm-load add color: #2b251a; line 65 .hs-seg-btn.on background from var(--accent-bright) to #1e2a38; on .start set --border: #e4e1d9 and --border-strong: #cfcabe so this cream screen never takes dark lines.

### art7: Setup and the game wear different clothes

- **Where:** Setup page, Build desk
- **Steps:** New game: look at Break ground. Then in a game open a lot, Build desk, and look at Break ground there, in light and dark.
- **Picture:** [ours](evidence/art_break_ground_three.jpg). Done better: [Frostpunk 2's menus use the same dark plates and accent as the game itself](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1601580/ss_f4e245bf6ec85b5306c789c27aadf56fe98cc1d6.1920x1080.jpg)
- **Score sheet:** point and score 1 (2), 2 (1.5). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** Night blue with cream paper and a gold button, then white and grey with a navy button. The same two words on three different buttons. It feels like two programs joined together.
- **The fix:** home.css: replace the fixed cream papers rgba(250,244,230) and brown inks with --surface-1, --text and --text-dim. src/index.css near line 1062: take the four glows off .start. pages.css .start-go: use the same primary button colors as .btn-primary.

### wrapping8: A save is a line of text, not a picture of your city

- **Where:** Saves, and Saves on the start screen
- **Steps:** Any game, Saves. Or the start screen with one save: the name is cut to imported renew-c...
- **Picture:** [ours](evidence/wrapping_saves.jpg). Done better: [Football Manager 26: Load Most Recent Career is a large tile in your club's color with its crest, in your club](https://i.ytimg.com/vi/ip9eL5ZQbZI/hq2.jpg)
- **Score sheet:** point and score 12 (1), 7 (1.5). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** Twenty years of building are shown as Jan 2000, $2.50M, 12/31/2026, Load. Nothing says this is my town, and autosaves name neither firm nor town.
- **The fix:** Take the 480 x 270 picture only on a named save, on quit and when the player opens Saves, never on the monthly automatic save. Store firm and town name in SaveMeta on every save, they are free. Old saves: the town map from the seed.
- **What the check found:** True. But the fix takes a picture each time a save is written. Reading the screen back every month would add work to each month, which is not allowed.

### wrapping10: No credits page, and licences are hidden or missing

- **Where:** Everywhere
- **Steps:** Search src for credits or licence: nothing a player can open. package/build-onefile.mjs line 90 puts the Inter and Lucide licences in an HTML comment. READ_ME_SHELL.txt names no licences.
- **Picture:** [ours](evidence/wrapping_first_view.jpg). Done better: [Against the Storm: studio name, each person and their job, over the game's own art](https://interfaceingame.com/wp-content/uploads/against-the-storm/against-the-storm-credits.png)
- **Score sheet:** point and score 12 (1). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** A game with no names on it looks made by nobody. Godot also asks that its licence text goes with the game, on a credits screen or in a file.
- **The fix:** New page Credits, opened from the title and the Esc menu. Studio and people first, then: Made with Godot Engine (Engine.get_license_text()), godot_wry, Inter, Lucide, Poly Haven, MakeHuman (from assets/life/CREDITS.txt). Also write the same text to licenses.txt beside the program in export-shell-godot.sh. Rules: https://docs.godotengine.org/en/stable/about/complying_with_licenses.html

### sound10: There is no credits page to name anyone, or any licensed sound

- **Where:** Settings, start screen
- **Steps:** Look through Settings, the start screen and the Primer: no Credits or licenses entry. The code has a license file for the icons that no page shows.
- **Picture:** [ours](evidence/sound_start.jpg). Done better: [The composer of the best free music says credits are usually on a Credits screen in the settings menu, and off](https://incompetech.com/music/royalty-free/faq.html)
- **Score sheet:** point and score 12 (2). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** A game with nobody's name on it looks unfinished, and CC BY music may not be sold in the game without the line.
- **The fix:** A Credits entry at the foot of Settings and on the start screen: game, music, sound recordings, fonts, icons, Godot. Text comes from one file, assets/sound/CREDITS.txt, with file, author, link, license and the date it was read, so a sound without a line cannot ship.

## Cause 2. Words and figures stand alone: no picture, face or mark

### ui1: You buy a building without ever seeing it

- **Where:** A listing (buy page)
- **Steps:** Mid save renew-cash, Market, For sale, click 331 Trinity Pl. Seen at 1920x1080 and 1280x720.
- **Picture:** [ours](evidence/ui_listing_no_picture.jpg). Done better: [Victoria 3: every building row carries its own picture, and the map stays in view beside the panel](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/529340/5c1c7e53f8f05c984026bf58a7805d7c4d7782a0/ss_5c1c7e53f8f05c984026bf58a7805d7c4d7782a0.1920x1080.jpg)
- **Score sheet:** point and score 7 (1.5), 4 (2). **How loud, 1 to 5:** 5. **Job:** medium
- **Why a stranger notices:** A $2.85M office is shown as four figures, a slider and a loan table. The game can draw that very building, and does so on the page after you own it. Any listing site shows a photo first.
- **The fix:** src/ui/panels/file/Buy.tsx: the still at the top of the right column, 160 px tall, at 1440 px and wider. Under that a small one, 120 x 80 px, beside the title. Leave the left column as it is. Add the Map button.
- **What the check found:** Same thing as first4, and the better version: it names the owner decision and answers it with a still. The size is wrong: 260 px at the top of the left column pushes the price slider and the loans down the page at 1280x720. Not run on a building you do not own.

### people1: Competitors are plain names in a table, with nothing to recognise them

- **Where:** City, Competitors, and every place a firm is named
- **Steps:** Load docs/many-players/saves/renew-cash.bwsave.json.gz, click City, Competitors
- **Picture:** [ours](evidence/people_rivals_table.jpg). Done better: [Capitalism Lab: every rival row starts with its own logo and a face, then three figures and a profit line](https://www.capitalismlab.com/wp/wp-content/uploads/2017/07/corp-list-new-1s-1000x445.jpg)
- **Score sheet:** point and score 7 (1), 2 (1). **How loud, 1 to 5:** 4. **Job:** medium
- **Why a stranger notices:** 24 rows of grey text look like an exported contact list. Nobody in it looks like an opponent.
- **The fix:** New src/ui/kit/FirmMark.tsx draws a flat flag as SVG. Pattern family from mind.capital: pension, insurer and core fund = frame, disc, lozenge; REIT = two bands, two bars, three bands; value add, opportunity, land and cross border = pile, diagonal, saltire; family, private and syndicator = hoist triangle, swallowtail, split; builder = gable, quarters, steps. Twelve cloth pairs (hex list in the notes), which may be swapped. Start at the hash of the name and step to the first flag no living firm of that family has, working through g.rivals in order. One or two letters from the name, skipping Co., Trust, Properties, Builders and the like. Put it left of the name in src/ui/FirmLink.tsx (24 x 16, no letter), in the Firm column of panels/StreetDesk.tsx (24 x 16), on cards (66 x 44) and on the firm page (96 x 64). Trial sheet: [people_mock_flags.jpg](evidence/people_mock_flags.jpg)

### people3: Your tenant has a painted sign in the city, plain text on its lease

- **Where:** Lease offer, renewal and Lease signed cards, tenant page
- **Steps:** Load renew-cash and press Advance twice (Mulberry Controls). For the renewal, load the rich late game save (made with tools/late/rich.mjs, year 20) and go to Aug 2020 (Tollgate Climbing).
- **Picture:** [ours](evidence/people_renewal_card.jpg). Done better: [Suzerain: six newspapers, each with its own lettering on its tab and at the top of its page](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1207650/c854b48f451cc3500db00d0f524aedfb6bb14f30/ss_c854b48f451cc3500db00d0f524aedfb6bb14f30.1920x1080.jpg)
- **Score sheet:** point and score 7 (1), 4 (2), 2 (1). **How loud, 1 to 5:** 4. **Job:** medium
- **Why a stranger notices:** The street says a shop lives here. The card says 'Gyms, amusements and gambling' and 'business quality 41/100'. They do not look like the same game.
- **The fix:** Keep the name in Inter as the title. Draw the sign as a small picture, 44 px high, beside it, with font files that ship. Shops first; offices keep plain words.
- **What the check found:** The best idea of the ten: the city already painted the sign. But it breaks 'One face, Inter' without saying so, and system fonts look different on another PC.

### people2: A lost bid does not say who beat you, again

- **Where:** Outbid card
- **Steps:** Load the rich late game save (made with tools/late/rich.mjs, year 20), bid about 28% under asking on eight or more listings, advance to Jul 2020. Five Outbid cards come in a row, three of them lost to Marlowe Kimball.
- **Picture:** [ours](evidence/people_outbid.jpg). Done better: [Anno 1800: an offer comes with the sender's picture on top and one line in their voice, always in the same cor](https://interfaceingame.com/wp-content/uploads/anno-1800/anno-1800-quest-offers.jpg)
- **Score sheet:** point and score 9 (1), 7 (1), 8 (2). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** Losing to a rival is the moment a rival should feel real. Here it is a two line receipt with the winner in the smallest text.
- **The fix:** In src/state/moneyCards.ts line 113, join the month's g.beaten entries by firm, as tests, paids and lasts are joined already. In panels/MoneyCards.tsx, put a strip on top with the firm's flag, its name at heading size and one line from facts: 'Third building it has taken from you this month. Owns 288.' List the addresses below with sold price and your price. It means fewer cards, not more. Trial: [people_mock_cards.jpg](evidence/people_mock_cards.jpg)

### people4: An offer for your building arrives with no sender

- **Where:** Open items, then Deals, Your sales
- **Steps:** Load the rich late game save (made with tools/late/rich.mjs, year 20) and read Open items: '171 Vesey St: offer $5.76M'. Click it.
- **Picture:** [ours](evidence/people_offer_no_sender.jpg). Done better: [Anno 1800: the sender comes first, then what they want, then yes or no](https://interfaceingame.com/wp-content/uploads/anno-1800/anno-1800-quest-offers.jpg)
- **Score sheet:** point and score 7 (1), 8 (2). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** Someone wants to buy your building for $5.76M and the game does not say who. After a click the name is in the smallest text on the page.
- **The fix:** Do the Deals row and the offer card first. Change the engine line in its own PR.
- **What the check found:** Real. The engine line changes saved text, so it needs one pnpm conserve and new recorded results. The row and the card are panels only.

### people8: Your own firm has a name but no face and no page

- **Where:** Menu top left and City, Record
- **Steps:** Load the rich late game save (made with tools/late/rich.mjs, year 20), look top left, then click City, Record
- **Picture:** [ours](evidence/people_own_firm.jpg). Done better: [Anno 1800: before the first island you pick an emblem and a color](https://interfaceingame.com/wp-content/uploads/anno-1800/anno-1800-choose-logo.jpg)
- **Score sheet:** point and score 7 (1), 2 (1), 1 (2). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** Twenty years and $150M later, the firm you built is two words in the corner of the menu. There is nothing to be proud of.
- **The fix:** Use the same FirmMark in the gold the map uses for your buildings, 36 x 24, left of the firm name in the menu, and 96 x 64 with the firm name as the head of Record. In GameSetup.tsx, draw it beside the name as you type. Clicking it steps to another pattern. It is already filled in, so setup gains no step.

### people10: Nine lenders look the same in every table

- **Where:** Capital, Lenders and a lender's page
- **Steps:** Load renew-cash, Capital, Lenders, then Alden Savings & Trust
- **Picture:** [ours](evidence/people_lender_file.jpg). Done better: [Against the Storm: a table as dense as ours stays readable because each row starts with a round face](https://interfaceingame.com/wp-content/uploads/against-the-storm/against-the-storm-consumption.png)
- **Score sheet:** point and score 7 (1), 6 (3). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** The bank that can take your building is a line of text. 'Score 31 of 100' is not how a banker feels about you.
- **The fix:** The same nine lender names appear in both saves, so nine drawn emblems are enough: lighthouse, safe, pelican, globe, keystone, fern, bowline knot, rope coil, tide. Round seal, one ink, menu icon line weight, in new src/ui/kit/LenderSeal.tsx: 24 px in tables, 56 px on the lender's page and on loan cards. First line on the page in place of the score: '2 loans to you, both current. 10 bps off your next one.' Have a person draw the final ones. Trial: [people_mock_cards.jpg](evidence/people_mock_cards.jpg)

### people5: The owner map gives 27 firms only eight colors

- **Where:** Map with owners shown, City box legend
- **Steps:** Load the rich late game save (made with tools/late/rich.mjs, year 20), City, Competitors, open a firm, Show on map, read the Owners legend
- **Picture:** [ours](evidence/people_map_colours.jpg). Done better: [Anno 1800: each company has one emblem and one color, chosen together at the start of the game](https://interfaceingame.com/wp-content/uploads/anno-1800/anno-1800-choose-logo.jpg)
- **Score sheet:** point and score 4 (2), 7 (1), 5 (2). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** 'Garrison Mutual Life +4 more' means the blue buildings belong to five different firms. The map cannot answer who owns this block. One firm color also sits right next to your own gold.
- **The fix:** Put one list of 12 grounds in src/ui/ownerTints.ts, used by both the flag and src/godot/lensItems.ts, replacing the 8 in FIRM_TINT. Color only the eight largest firms on the map and leave the rest one grey. If two of the eight share a color, the smaller goes grey. In MapHud.tsx, draw the flag instead of the color square, one firm to a row, then 'N others'. Drop the ochre that sits near your gold.

### people7: Who runs a firm is hidden at the bottom of a closed fold

- **Where:** City, Competitors, a firm's page
- **Steps:** Load renew-cash, City, Competitors, Garrison Mutual Life, open 'Mandate and finances' and scroll to the end
- **Picture:** [ours](evidence/people_firm_page.jpg). Done better: [Capitalism Lab: the right half is a firm's page](https://www.capitalismlab.com/wp/wp-content/uploads/2017/07/corp-list-new-1s-1000x445.jpg)
- **Score sheet:** point and score 7 (2), 2 (1). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** The name of the biggest firm in town is the size of a button label. Then comes a table. There is nobody to beat.
- **The fix:** FirmPage in panels/CompetitorCards.tsx and the heading in StreetDesk.tsx: a head with the 96 x 64 flag, the name in the largest size and one line from mind.people[0]: 'Run by Will Varga, who came up through an insurer's mortgage desk.' Move 'With you' to be the first table. Take the Type, Founded and Run by rows out of the table, since the head now says them.

### people9: Your three brokers are three rows of percentages

- **Where:** Market, Brokers
- **Steps:** Load renew-cash, click Market, Brokers
- **Picture:** [ours](evidence/people_brokers.jpg). Done better: [Suzerain: a fixed set of sources, each with its own lettering, always in the same row at the top](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1207650/c854b48f451cc3500db00d0f524aedfb6bb14f30/ss_c854b48f451cc3500db00d0f524aedfb6bb14f30.1920x1080.jpg)
- **Score sheet:** point and score 7 (1), 8 (2). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** A broker is the person who calls you first. Here it is '3, halved' and 'Apartments about 33%', and most of the page is empty.
- **The fix:** One plain plate in Inter for each office, one line from brokerRel under it, percentages below. No brass, no serif.
- **What the check found:** Real but deep in one page. Brass and serif letters make a second look for one place only.

### moments10: Losing a bid says nothing at all

- **Where:** Any page, month a listing ends with your bid open
- **Steps:** Save renew-cash, bid below asking on 40 North Jarvis St, 120 Spring St, 225 Assembly St and 159 State St, then Advance until they end. The outbid card in the picture was forced in the store.
- **Picture:** [ours](evidence/moments_outbid_forced.jpg). Done better: [Two Point Campus: news comes from a named person with a face and a signature, so you know who is speaking](https://cdn.mos.cms.futurecdn.net/rajiXsgPTmakCK7DKS7sik.png)
- **Score sheet:** point and score 9 (1), 7 (1), 8 (2). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** Four bids ended and only the news list said so. When a rival does win, the card gives the firm as a plain word, so there is nobody to be annoyed at.
- **The fix:** One corner card for the month's lost bids (people2), and one row in it for a listing taken off the market while your bid was open.
- **What the check found:** 'Says nothing at all' is too much. What is left: a listing that ends while your bid is open is only a news row. Join with people2.

## Cause 3. The first look at the town is a map from above with a page of rules on it

### first2: The first look at the city is its dullest angle

- **Where:** First view of a new game
- **Steps:** New game, Town, seed 4242, Break ground. Wait for the flight to end. Same with Hartbourne Landing in a shared still of this screen.
- **Picture:** [ours](evidence/first_3b_after_flight.jpg). Done better: [Against the Storm opens tilted and close enough to see walls, light and people](https://interfaceingame.com/wp-content/uploads/against-the-storm/against-the-storm-hint.png)
- **Score sheet:** point and score 1 (1), 3 (3). **How loud, 1 to 5:** 4. **Job:** small
- **Why a stranger notices:** From nearly straight above, the town is flat brown roofs on a blue sheet, and the biggest words on it are the name of one small park in Godot's default font. The same town from a lower camera looks like a studio game: [first_9_same_town_lower_camera.jpg](evidence/first_9_same_town_lower_camera.jpg).
- **The fix:** prototypes/street-block/godot/shell.gd: carry pitch_off inside _fly_to and _fly_step like focus and dist. Opening flight ends at 520 m with pitch_off -0.35; every later flight eases pitch_off back to 0. Leave the letters to city2.
- **What the check found:** The picture is right: from above the town is flat roofs. But pitch_off is never carried by a flight, so -0.35 would stay for the whole game: a flight to a building at 90 m would drop from about 42 to about 22 degrees and hide more small buildings (makes first6 worse). The font part is the same thing as art4 and city2.

### first3: 51 buttons and figures at once, and the card hides the town

- **Where:** First view of a new game
- **Steps:** New game, Town, seed 4242, no click yet.
- **Picture:** [ours](evidence/first_3_firstview.jpg). Done better: [Against the Storm: one portrait with one line, one bar, zero figures](https://interfaceingame.com/wp-content/uploads/against-the-storm/against-the-storm-hint.png)
- **Score sheet:** point and score 1 (1), 3 (3), 5 (2). **How loud, 1 to 5:** 4. **Job:** medium
- **Why a stranger notices:** 40 buttons, 11 figures and 157 words. 26% of the screen is covered at 1080 and 44% at 720. The brightest thing is a white card of rules in the middle of the town. Several buttons do nothing yet: Back is grey, Hide panel has no panel to hide, Your buildings and Mine have none to show. Perf is on show.
- **The fix:** src/ui/PrimerOffer.tsx: replace the five rows by one card, 560 px wide, bottom middle above the map bar: 'Buy your first building', '72 for sale. Cash $2.50M', one solid button, Close. The rows stay in the Primer. Keep the menu and top bar. Perf goes behind Settings (wrapping4).
- **What the check found:** The numbers hold. The fix is not the smallest: hiding the left menu, the time buttons and the map bar changes the screen twice for a new player and takes away what the card talks about. The finding itself says the card and the camera matter more.

### first7: The first step is a 72 row table, while a superb map goes unused

- **Where:** Start card, Open Market
- **Steps:** First view, press Open Market. Then on the map press For sale in the bottom row.
- **Picture:** [ours](evidence/first_4_market.jpg). Done better: [Cities: Skylines II answers a question by turning the city grey and coloring the buildings that count](https://images.ctfassets.net/u73tyf0fa8v1/490I4NOMq6kLcikZOUKXag/39a049bf6d6d7ddda8edd0d0951aaf41/cities-skylines-ii-highlight11-02_Happiness.jpg)
- **Score sheet:** point and score 3 (1), 1 (1). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** Two clicks in, the city is behind a white veil and the player reads cap rates. The game already has the right screen: the For sale layer turns the town white and lights every building for sale ([first_9b_forsale_layer.jpg](evidence/first_9b_forsale_layer.jpg)).
- **The fix:** src/ui/PrimerOffer.tsx: main button 'Show for sale' closes the card and calls setLens('listings'). A second plain button keeps Market. Land it after city3 and city7.
- **What the check found:** A fair point, and the layer does read at once. But the start card stays open when a layer is switched on, so it would still cover the town. The building card already has Make offer and Open building, so no 'See the listing' button is needed. The red is washed out until city3 is fixed.

## Cause 4. The city does not follow the panels, and its marks look like test lines

### city1: First click on a building puts no mark on it

- **Where:** City, building card open
- **Steps:** Mid save docs/many-players/saves/renew-cash.bwsave.json.gz, press Decide later, click any building you have not opened yet (I used 461 Trinity Pl, 1000840004), leave the mouse still. The camera flies, the card opens, no line is drawn on the building. The mouse now rests on 536 Trinity Pl, which gets the only outline and a hover card.
- **Picture:** [ours](evidence/city_firstclick.jpg). Done better: [Cities: Skylines II, 2026 trailer at 0:49: the chosen college is outlined green round its real shape, with its](https://store.steampowered.com/app/949230/)
- **Score sheet:** point and score 4 (2), 10 (2). **How loud, 1 to 5:** 5. **Job:** small
- **Why a stranger notices:** They click a building and the game marks the one next to it. The panel and the city look like two programs that do not talk.
- **The fix:** src/godot/bridge.ts, sync(), line 399: add `|| selVer !== nativeReadsVersion()` to the selection test and set `selVer = nativeReadsVersion()` inside it, as lines 433 and 445 already do for colors and finishes. In src/godot/selMessage.ts use `[bbl]` when siteDeeds comes back empty, so the first frame has a line too.

### city3: Map colors do not match their own key

- **Where:** City, Demand (also For sale, Land, Vacancy)
- **Steps:** Mid save, press Demand on the map bar at middle height. Compare the city with the key at the bottom.
- **Picture:** [ours](evidence/city_demand_now_and_fixed.jpg). Done better: [Cities: Skylines II: the colors on the city are the colors in the key, over a grey city, and buildings keep th](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/949230/d4d026f575a122df399763c566cecaa625cc41be/ss_d4d026f575a122df399763c566cecaa625cc41be.1920x1080.jpg)
- **Score sheet:** point and score 4 (2), 6 (2). **How loud, 1 to 5:** 5. **Job:** small
- **Why a stranger notices:** The key runs deep red to violet; the city shows pink, cream and baby blue. Roof and wall take the same tone, so blocks melt into flat lumps. It looks washed out and nobody can read a value off it.
- **The fix:** prototypes/street-block/godot/city.gd, _build_lens(), after `var mat := _flat_material(1.0)` (line 1437): add `mat.vertex_color_is_srgb = true`, as line 463 and the filter in shell.gd already do. In the same function darken wall faces to 0.62 to 0.82 of the roof color by which way they face.

### city2: Park names shout in a different typeface

- **Where:** City, first view and every view from above
- **Steps:** Start any new town, or load the mid save, with Names on (the default bar button). Look at the city at the opening height.
- **Picture:** [ours](evidence/city_names_now_and_fixed.jpg). Done better: [Frostpunk 2 lets the chosen district and its color carry the picture; words on the city stay small and in the ](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1601580/4067317ba974c84492ae53d23f6a8457cad6434b/ss_4067317ba974c84492ae53d23f6a8457cad6434b.1920x1080.jpg)
- **Score sheet:** point and score 2 (2), 4 (2). **How loud, 1 to 5:** 4. **Job:** small
- **Why a stranger notices:** The largest words on the first screen are pale green with a thick black edge, about 38 px tall, in the engine's default face, lying over rooftops, while every panel is 12 to 14 px Inter. It looks like a test label nobody styled, and it is the first thing they see.
- **The fix:** prototypes/street-block/godot/city.gd, _label() (line 278): set the font to the Inter file the page already ships, weight 600, white. In _place_label() (line 355) use size 24 for parks, stations and water and 28 for districts, outline 5 px black at 70%. I drew size 20: it matches the panels but is a little weak over trees, so 24. Correction: Put an Inter file in prototypes/street-block/godot, add it to the copy list in prototypes/street-block/tools/export-shell-godot.sh, set it in city.gd _label at weight 600. Sizes and outline as written: 24 and 28, outline 5.
- **What the check found:** Same thing as art4 and part of first2, and the best of the three because it was drawn. The Godot side cannot read a file inside the page, so the font has to be added there, and the export script would leave it behind.

### city5: You cannot find your own buildings

- **Where:** City, 'Your buildings' on the map bar
- **Steps:** Mid save, 13 buildings owned, Mine on. Look at the opening height, then press 'Your buildings'. Left half of the picture: 'Your buildings' on. Right half: 'City'.
- **Picture:** [ours](evidence/city_yourbuildings_vs_city.jpg). Done better: [Anno 1800: the farm and its fields are lit and everything else goes clearly dark](https://interfaceingame.com/wp-content/uploads/anno-1800/anno-1800-building-layouts.jpg)
- **Score sheet:** point and score 4 (2), 2 (2). **How loud, 1 to 5:** 4. **Job:** small
- **Why a stranger notices:** This is a game about owning a city and eight years in you cannot see what you own. The button made for it only makes the picture a bit duller.
- **The fix:** src/godot/mapMarks.ts: for the player's own filter set lit[b] = 'mine' for every owned lot, and dim 0.42, the same as for a firm. Nothing in shell.gd.
- **What the check found:** True. The fix is bigger than needed: shell.gd already draws the gold glaze for 'mine', so only the page has to send it. 0.30 is darker than the setting already in use for a firm.

### city6: Outline is drawn through walls onto the wrong building

- **Where:** City, chosen or owned building
- **Steps:** Mid save, choose 461 Trinity Pl twice, or choose 2 Post Office Sq. Left half: the game. Right half: my scratch version.
- **Picture:** [ours](evidence/city_outline_now_and_fixed.jpg). Done better: [Anno 1800 marks the chosen building itself and shows its reach on the streets round it; nothing cuts across a ](https://www.gamepressure.com/anno-1800/gfx/word/126922125.jpg)
- **Score sheet:** point and score 4 (2), 2 (2). **How loud, 1 to 5:** 4. **Job:** medium
- **Why a stranger notices:** A yellow box lies across the roof, the front and the neighbours. It reads as a drawing error, not as 'this one'. Chosen and owned are the same gold, so near your own buildings you cannot tell which is chosen.
- **The fix:** A second copy of lot_line.gdshader without depth_test_disabled, used by sel_mi only. lot_marks.gd line 36: white, 4 px, on the ground and once along the roof edge. Owned and hover stay as they are. No darkening.
- **What the check found:** Holds, the best of the group: ui6, art5 and half of first6 are the same thing, and this one was drawn. But the shader is shared, so the change also hits hover and owned, and darkening the whole city on each click makes the city flash in the most common job.

### city7: Three of five map colors have no key

- **Where:** City, For sale, Land and Vacancy
- **Steps:** Mid save, press Vacancy, then Land, then For sale on the map bar. Demand and Vacant land show a key; these three show nothing.
- **Picture:** [ours](evidence/city_vacancy_nokey.jpg). Done better: [Cities: Skylines II shows a named color bar for every color mode, in the same place each time](https://images.ctfassets.net/u73tyf0fa8v1/490I4NOMq6kLcikZOUKXag/39a049bf6d6d7ddda8edd0d0951aaf41/cities-skylines-ii-highlight11-02_Happiness.jpg)
- **Score sheet:** point and score 6 (2), 4 (2). **How loud, 1 to 5:** 4. **Job:** small
- **Why a stranger notices:** Half the city turns white and some roofs turn blue. Is blue good or bad? Nothing says. It feels half built because the button next to it has a proper key.
- **The fix:** src/ui/MapControls.tsx: add one small key in the place of DemandKey, in SiteKey's style. Vacancy: a bar from white to blue, '0% vacant' to '100% vacant'. Land: a bar from white to orange with the lowest and highest $/sf in town. For sale: one red swatch, 'For sale', and the count.

### city8: Closing a page leaves you in another part of town

- **Where:** Portfolio row, property page, then X
- **Steps:** Mid save, stand anywhere in the city, press Portfolio, click 2 Highland Ave, press X or Escape. The card says 2 Highland Ave; the city shows Stanwich Common and the building is not in view.
- **Picture:** [ours](evidence/city_back_elsewhere.jpg). Done better: [Frostpunk 2 ties the person's message to the place it is about, with the place in view](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1601580/ss_6f2482822403b80bc3f310278cc33a103d908ee6.1920x1080.jpg)
- **Score sheet:** point and score 4 (2). **How loud, 1 to 5:** 4. **Job:** small
- **Why a stranger notices:** The card names a building that is nowhere on the screen. The city feels like wallpaper that has not noticed what you were doing.
- **The fix:** src/state/store.ts: fly when a property page closes to the map and its building is not the last one flown to, with the same flyTo line as focus. Leave openProperty alone.
- **What the check found:** True. But flying on open breaks what goBack counts on: open a page from the map, press Back, and the camera is now somewhere else. It also moves the city behind a page nobody can see through.

### city10: Photo mode keeps the yellow ownership lines

- **Where:** Photo mode
- **Steps:** Mid save, choose 2 Post Office Sq, press Photo or P with Mine on (the default).
- **Picture:** [ours](evidence/city_photo_lines.jpg). Done better: [Cities: Skylines II puts marks on the city while you work and can take a clean picture of the same place](https://images.ctfassets.net/u73tyf0fa8v1/12xJAgMoEC5mRChMbHXadR/da34120a699010193ca1a42652bf3bb3/cities-skylines-ii-highlight11-07_Chirper.jpg)
- **Score sheet:** point and score 2 (2), 12 (2). **How loud, 1 to 5:** 4. **Job:** small
- **Why a stranger notices:** This is the picture a player would post. It has a yellow box floating across four buildings and gold strips on a roof, so it looks like a screen capture from an editor.
- **The fix:** prototypes/street-block/godot/shell.gd, message "photo" (line 368): add `marks.visible = not photo` and hide the owned roof bands and the site and neighbour lines the same way; show them again on leaving.

### ui6: The chosen building is a flat line drawn through walls

- **Where:** City view with a building card open
- **Steps:** My save afterbuy.bwsave.json, choose 2 Post Office Sq, move the mouse away, wait 30 s for the drawn city to settle.
- **Picture:** [ours](evidence/ui_selected_line_through_walls.jpg). Done better: [Anno 1800: the chosen warehouse itself is outlined and its panel opens beside it](https://www.gamepressure.com/anno-1800/gfx/word/126922125.jpg)
- **Score sheet:** point and score 4 (2.5). **How loud, 1 to 5:** 4. **Job:** medium
- **Why a stranger notices:** A gold rectangle lies on the ground, shows through the front wall and runs over the neighbor's roof, so it reads as a drawing error. The building has a second gold line on its roof only because it is yours. Someone else's chosen building has no mark on the building at all.
- **The fix:** Use the corrected fix of city6.
- **What the check found:** Same thing as city6, art5 and the second half of first6. The fault is plain. Corner lines and a darker city on every click are more than is needed, and the shared shader means one change moves all lines.

### art4: City names use the engine's default letters

- **Where:** Map view, with Names on, which is the default
- **Steps:** Start any new game and look at the first view of the town, or open the Demand map.
- **Picture:** [ours](evidence/art_city_names_font.jpg). Done better: [Frostpunk 2 uses the same lettering and shapes on its map and in its menus](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1601580/ss_f4e245bf6ec85b5306c789c27aadf56fe98cc1d6.1920x1080.jpg)
- **Score sheet:** point and score 1 (2), 2 (1.5). **How loud, 1 to 5:** 4. **Job:** small
- **Why a stranger notices:** Big mint words with a thick black edge sit on top of the city in letters used nowhere else in the game. It looks like a debug label from a game engine.
- **The fix:** Use the corrected fix of city2.
- **What the check found:** Same thing as city2 and the last part of first2. True. But a font put in the godot folder would not reach the Windows build, because the export script does not copy it.

### first6: The building you just bought is hidden behind its neighbors

- **Where:** Map after a purchase
- **Steps:** After closing on 309 Bay Ave, press Map.
- **Picture:** [ours](evidence/first_7b_owned_crop.jpg). Done better: [Cities: Skylines II, 2026 trailer at 0:49: a bright line traces the building's real shape, with a pin above it](https://store.steampowered.com/app/949230/)
- **Score sheet:** point and score 4 (2). **How loud, 1 to 5:** 4. **Job:** medium
- **Why a stranger notices:** The camera stops 90 m from a two floor shop with taller buildings in front. The middle of the picture is somebody else's white tower. The gold line is drawn on the ground and shows through three neighbors, so it seems to mark them.
- **The fix:** prototypes/street-block/godot/shell.gd _fly: ask world.sites.skyline for the lot and raise the pitch for that one flight only, until the roof middle is clear, 62 degrees at most. No turning. Leave the lines to city6.
- **What the check found:** True for small buildings, which is all a new player can buy. Turning the map under the player loses their sense of north, and it is more than needed. The outline half is the same thing as ui6 and city6.

### art5: A building you don't own gets your gold when clicked

- **Where:** Map view, a chosen building
- **Steps:** renew-cash save, click 331 Trinity Pl, which is for sale and owned by Vandermeer Capital.
- **Picture:** [ours](evidence/art_picked_gold.jpg). Done better: [Frostpunk 2 uses gold on the map for one thing only: the district you have chosen](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1601580/4067317ba974c84492ae53d23f6a8457cad6434b/ss_4067317ba974c84492ae53d23f6a8457cad6434b.1920x1080.jpg)
- **Score sheet:** point and score 4 (2). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** The map says gold means your buildings, and the chosen building is the same gold. In a street where you own things you can't tell which one the card is about, or whether it is yours.
- **The fix:** prototypes/street-block/godot/lot_marks.gd _ready(): change sel_mi = _layer(GOLD, 5.0, 12) to _layer(Color(1, 1, 1, 1), 5.0, 12). Hover stays thin white at 2 px and 80%. Gold is then only ever yours.

### art10: On the Demand map, best and worst are both pink

- **Where:** Map view, Demand
- **Steps:** renew-cash save, press Demand in the bar under the map, zoom out until the whole town shows.
- **Picture:** [ours](evidence/art_demand_paint.jpg). Done better: [Cities: Skylines II paints its happiness view so good and bad areas read at a glance, without the key](https://images.ctfassets.net/u73tyf0fa8v1/490I4NOMq6kLcikZOUKXag/39a049bf6d6d7ddda8edd0d0951aaf41/cities-skylines-ii-highlight11-02_Happiness.jpg)
- **Score sheet:** point and score 5 (2), 6 (2.5). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** The town turns into pastel candy. The weakest lots on the edge and the strongest by the common both look pink, and the paint on the city doesn't match the strong colors in the key.
- **The fix:** Land city3's line (city.gd line 1437) and leave demandTiers.ts alone. Look again after that.
- **What the check found:** What you see is real, but the cause is the washed out paint in city3, not the ramp. With city3's one line, Low is deep red and High is magenta. The 11 colors are a stated choice, so that weak towns still use the full range. A new ramp is taste.

## Cause 5. Panels are white paper with nothing from the town in them

### ui2: Every page bleaches the city to pale cream

- **Where:** All pages: Portfolio, Leasing, Deals, Market, Capital, listing
- **Steps:** Late save with the real city, open Market at 1920x1080.
- **Picture:** [ours](evidence/ui_page_bleaches_city.jpg). Done better: [Victoria 3 budget: the page is docked at the left edge and the map stays bright and alive on the rest of the s](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/529340/67b8a722d24c05abe47444df64ad6201f893678d/ss_67b8a722d24c05abe47444df64ad6201f893678d.1920x1080.jpg)
- **Score sheet:** point and score 3 (1.5), 2 (2). **How loud, 1 to 5:** 4. **Job:** small
- **Why a stranger notices:** The best thing in the game turns into washed out strips of about 214 px at each side whenever you do ordinary work. It looks like a web page laid over a faded photo.
- **The fix:** src/ui/system/shell.css .app .page-backdrop: background rgba(18, 20, 24, 0.55). Nothing else. Do not move the page.
- **What the check found:** Same thing as art2. The white veil is not needed. But at 0.25 the strips look live, and with the page moved left there are 400 px of city that look ready to use, where a click closes the page.

### art2: Opening a page turns the city into white fog

- **Where:** Any page over the map (Market, Portfolio, Capital, Deals)
- **Steps:** Late save (Feb 2020), light theme, click Market. Left half light, right half the same page in dark.
- **Picture:** [ours](evidence/art_page_fog.jpg). Done better: [Frostpunk 2 keeps the city dark and readable behind its panels, so you never leave the place you run](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1601580/4067317ba974c84492ae53d23f6a8457cad6434b/ss_4067317ba974c84492ae53d23f6a8457cad6434b.1920x1080.jpg)
- **Score sheet:** point and score 3 (2). **How loud, 1 to 5:** 4. **Job:** small
- **Why a stranger notices:** The best thing in the game bleaches out every time you open a page. It feels like leaving the game to do paperwork.
- **The fix:** broadway-and-wall/src/ui/system/shell.css line 275, .app .page-backdrop: change background from color-mix(in srgb, var(--surface-0) 88%, transparent) to rgba(18, 20, 24, 0.55) in both themes. The page sheet itself stays solid.

### ui4: A crop of most panels could be any office app

- **Where:** Portfolio, Leasing, Market, Capital, building card
- **Steps:** Mid save, open the four desks in turn at 1920x1080 and crop the table from each.
- **Picture:** [ours](evidence/ui_four_tables.jpg). Done better: [Against the Storm took the material off its panels in 2022, players objected, and it came back on the frame an](https://eremitegames.com/wp-content/uploads/2022/04/UI-Improvements-After.jpg)
- **Score sheet:** point and score 2 (2). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** Inter, white boxes, 1 px beige lines, 3 px corners. No material, shape or letter comes from the town, so a stranger cannot name the game from a crop. Only the Build desk and your own building's page escape it, because they show buildings.
- **The fix:** One material, one place: an address plate. On the head of the building card, the building's page, the listing and the Build desk (GlanceCard.tsx head and .page-head on .page-property): ground #1e2a38, address in white at 20 px, a 1 px line inset 3 px from the edge, gold #f2c353 if you own it and white if you do not, the same gold as the roofs on the map. Tables, buttons and all other heads stay plain. CHALLENGES the rule 'should read like software a REIT uses' and 'color only for gain, loss, warning'. A sensible art director could pick another material; that there is none is a fact.

### art6: Yours is gold in the city but a black dot in panels

- **Where:** Building card, property page, map
- **Steps:** Late save, choose 513 Court St. Look at its roof, then at the mark beside You on the card.
- **Picture:** [ours](evidence/art_gold_vs_black_dot.jpg). Done better: [Against the Storm carries the same few materials and accents through its whole screen, so the panels belong to](https://interfaceingame.com/wp-content/uploads/against-the-storm/against-the-storm-hud-5.png)
- **Score sheet:** point and score 4 (2.5), 5 (3). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** The game builds a lovely sign for ownership, a gilt roof, then drops it the moment a panel opens. I counted eight different marks for yours.
- **The fix:** tokens.css: add --own #9a7412 in light and #f2c353 in dark, and use it in the four places named. Leave --warn alone. WalkMap.tsx draws on a canvas, so it must read the value, not the name.
- **What the check found:** True that yours has no one color. It names the color rule it challenges. The count of eight I could not repeat, and the gaps are not 5.8 and 10.1 by the usual formula. Moving the warning color touches every page and also brings it nearer to the loss red (25 down to 20).

## Cause 6. There is no sound system

### sound1: There is no music anywhere, not even on the start screen

- **Where:** Start screen, setup, loading, play
- **Steps:** Open the game. Any save. Search the repo for ogg, wav, mp3 or a Godot audio node: none exist. Sounds.tsx is mounted only while playing (App.tsx line 110).
- **Picture:** [ours](evidence/sound_start.jpg). Done better: [Victoria 3 plans silence: a track plays, then a mood, then a wait, then the next track](https://clan.akamai.steamstatic.com/images/40579353/0d8b0fa9d19bc0d88ab3b7027c96344ccc7f9c11.png)
- **Score sheet:** point and score 11 (1), 1 (2). **How loud, 1 to 5:** 5. **Job:** large
- **Why a stranger notices:** Every one of the seven games answers within seconds of launch with music. A silent title reads as unfinished or broken sound.
- **The fix:** sound.gd with a Music bus, one title track and three or four for play first. The rest later. Quiet by default, with a slider.
- **What the check found:** A stranger hears silence in the first second. Fourteen tracks is not the smallest step.

### sound2: The living city makes no sound at any height

- **Where:** Map, street view, walking
- **Steps:** Any save with the city on. Zoom from the whole island (2600 m) to the street (4 m) or press Walk. Read city.gd, atmosphere.gd, sites.gd, flow.gd: no audio node.
- **Picture:** [ours](evidence/sound_street.jpg). Done better: [Cities: Skylines II layers follow the camera, near and far traffic are different sounds, rain adds a layer, bi](https://colossalorder.fi/news/development-diary-12-sound-music/)
- **Score sheet:** point and score 11 (1). **How loud, 1 to 5:** 4. **Job:** large
- **Why a stranger notices:** Cars, buses, cranes, rain and a harbour are drawn in detail and move, with no sound. The better the city looks, the odder that is, most of all when walking.
- **The fix:** In sound.gd, a City bus with seven layers driven by what the city already knows: high bed (camera dist from 250 m, full at 900 m), street (full under 120 m, gone at 500 m, by cars near in flow.gd), nearest 3 sites within 450 m (sites.gd), parks (under 300 m, April to September), water plus a ship horn every 4 to 9 minutes, rain (sky message precipitation), winter wind. All sources are checked CC0 recordings, most from New York; links in the notes file. Random start point. A page open over the city lowers it 8 dB and dulls it in 400 ms. Do not tie it to the bridge's pause message: it flips at every Advance and would pump.

### sound8: One Sounds switch, no volumes, and it plays on behind other windows

- **Where:** Settings, General; start screen
- **Steps:** Open Settings: Sounds, On or Off. No slider. The start screen offers Video settings only. No code stops sound when the window loses focus.
- **Picture:** [ours](evidence/sound_settings.jpg). Done better: [Cities: Skylines II has an Audio page with a master volume, interface, menu music, game, radio, ambience and m](https://colossalorder.fi/_astro/01-Advanced-sound-options.BdlfKVMq_sM5tN.webp)
- **Score sheet:** point and score 11 (1), 12 (2). **How loud, 1 to 5:** 2. **Job:** medium
- **Why a stranger notices:** A sound page with sliders is the first thing players look for. Its absence says there is no sound.
- **The fix:** Land the sliders in the same PR as the first music and city sound, not before.
- **What the check found:** Real, but four sliders with nothing behind them would be worse. Same thing as wrapping9.

### sound9: The six cues are bare tones with no limit on repeats

- **Where:** Any refused action, milestone, year end
- **Steps:** Cause five refusals in quick succession: five notes of 164.8 Hz start on top of each other (I counted them). All cues are sine or triangle notes made by the browser, peak 0.03 to 0.07.
- **Picture:** [ours](evidence/sound_log.jpg). Done better: [Victoria 3 builds each event from recorded layers](https://clan.akamai.steamstatic.com/images/40579353/5c2380d99276aa017a531f2d842f02126250b9ef.png)
- **Score sheet:** point and score 11 (1), 2 (2). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** I cannot hear them. By their make, plain sine notes are what a phone or a web demo makes, and nothing ties them to this game.
- **The fix:** Keep the same tunes, change the instrument: render the notes from real recorded piano, vibraphone and tubular bells (VCSL, CC0, no credit needed, https://github.com/sgossner/VCSL). Add one master volume node and a limiter, a 400 ms gap for refusals, one big sting at a time. The rule in Sounds.tsx that no files ship has to go: I challenge it, since no music or city sound is possible under it.

### wrapping9: Sound is one switch, and graphics names are out of order

- **Where:** Settings
- **Steps:** Any game, Settings. General: Sounds On. Graphics: Ultra, Extreme, Max, High, Medium, Low, then Use Low for Manhattan.
- **Picture:** [ours](evidence/wrapping_settings_testing_money.jpg). Done better: [Anno 1800: an Audio tab with master, music, effects, menu and voice sliders](https://interfaceingame.com/wp-content/uploads/anno-1800/anno-1800-audio.jpg)
- **Score sheet:** point and score 11 (1), 12 (1). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** Players open Settings first. No volume slider tells them there is no real sound. Nobody can say whether Ultra, Extreme or Max is the strongest.
- **The fix:** VideoSettings.tsx: list Low, Medium, High, Max, Extreme, Ultra from left to right and keep all six. MiscPages.tsx: one Volume slider now, for the cues there are. More sliders only when there is music and city sound.
- **What the check found:** Half wrong. The six buttons are in order, strongest first, so they are not out of order; the names just do not say it. Reducing them to five would drop a level people have saved. The missing volume is true.

## Cause 7. The build still wears its test clothes

### wrapping1: The program is called GodotPanelsTest and opens with Godot's own logo

- **Where:** Desktop, taskbar, window title and splash
- **Steps:** Read tools/export-shell-godot.sh, godot/project.godot and godot/export/export_presets.cfg in prototypes/street-block. For the splash I ran an empty Godot 4.8 project with the same name setting and no splash setting, as ours has none.
- **Picture:** not kept, it shows another project's logo. Done better: [Against the Storm: the game's own logo is on the loading picture](https://interfaceingame.com/wp-content/uploads/against-the-storm/against-the-storm-loading.png)
- **Score sheet:** point and score 12 (1), 1 (1.5). **How loud, 1 to 5:** 5. **Job:** small
- **Why a stranger notices:** It is the first thing they see: the file they click, the icon in the taskbar, the title bar reading Broadway & Wall (Godot city, game panels), then a robot. All of it says test before the game has drawn anything.
- **The fix:** 1) tools/export-shell-godot.sh: name the file Broadway and Wall.exe, and the zip to match. Change the same name in tools/release.sh, tools/Benchmark.cmd and tools/bench.ps1 line 15. 2) Same script: config/name="Broadway & Wall". 3) godot/project.godot: application/boot_splash/image = our mark as PNG, application/boot_splash/bg_color = #16303f, application/config/icon = our 256 px mark. 4) godot/export/export_presets.cfg: application/modify_resources=true, application/icon, product_name, company_name, file_version. 5) Drop READ_ME.txt, whose first line says (prototype), and move Benchmark.cmd to a second zip. Keep support/build.txt: crash_report.gd line 90 reads it. TRAP: the user folder carries config/name, so renaming makes every save look lost. Set use_custom_user_dir=true and custom_user_dir_name="Broadway and Wall", and copy the old folder over at first start. Correction: As written, plus: keep the read-me and change only its first line; change the name in windows-build.yml lines 4, 133 and 137; set use_custom_user_dir=true with custom_user_dir_name pointing at the folder in use today, so no save moves. Try that on Windows with an old save before it lands. Leave the second zip out.
- **What the check found:** True, and the first thing anyone sees. Corrections: the read-me also tells a player how to get past the Windows warning, so it must stay. The build workflow has the name too and would break. The save folder trap is real, but copying the old folder is not the smallest way.

### wrapping4: Test tools are on show: Testing money and Perf

- **Where:** Settings, Saves, and the map's bottom left corner
- **Steps:** Any game, Settings, Display: Testing money, Adds $100M on the Saves page. Turn it on, open Saves: a tab called Testing with Add $100M. Perf sits on the map and on pages.
- **Picture:** [ours](evidence/wrapping_saves_testing_perf.jpg). Done better: [Anno 1800: options are four plain tabs](https://interfaceingame.com/wp-content/uploads/anno-1800/anno-1800-audio.jpg)
- **Score sheet:** point and score 12 (1). **How loud, 1 to 5:** 4. **Job:** small
- **Why a stranger notices:** The word Testing in a paid game says it is not finished. A button giving $100M in a game about money makes every success look cheap. Perf opens a box about JS memory and Main thread blocked.
- **The fix:** MiscPages.tsx: hide the Testing money switch unless the page has ?dev=1 or the program was started with --dev. PerfPanel.tsx: draw the Perf button only when one new switch in Settings, Display, 'Performance box', is on; off by default.
- **What the check found:** True that both look unfinished. But the Frame rate switch already shows its number in the menu foot, not where the finding says, so its fix would print the rate twice and lose the box the owner asked for.

### wrapping5: Right click and F12 can show the web browser underneath

- **Where:** Any panel, in the Windows program
- **Steps:** Read prototypes/street-block/godot/shell.gd line 154 (devtools true) and src/godot/bridge.ts line 284 (the menu is blocked over the city only). Then godot_wry 1.0.2 and wry 0.50.4: Edge's menu is always on, its keys are on by default.
- **Picture:** [ours](evidence/wrapping_settings_testing_money.jpg). Done better: [Anno 1800: every menu in the game is the game's own](https://interfaceingame.com/wp-content/uploads/anno-1800/anno-1800-game-paused.jpg)
- **Score sheet:** point and score 12 (1), 2 (2). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** Strategy players right click all the time. By the code, they get Edge's own menu with Refresh and Inspect. F12 is Steam's screenshot key, and here it would open developer tools. Settings already shows a browser part: the bright blue Mouse speed slider.
- **The fix:** 1) shell.gd line 154: web.set("devtools", OS.is_debug_build()). 2) src/godot/bridge.ts line 284: call preventDefault for every contextmenu event except in a box you type in. 3) Same file, keydown, capture: preventDefault on F5, F7, F12, Ctrl+R, Ctrl+P, Ctrl+F, Ctrl+G, Ctrl+J, Ctrl+U and Ctrl+plus or minus. 4) MiscPages.tsx line 138: give the Mouse speed slider the setup slider's look (#2f4f75 bar, 1 px grey line).

### wrapping7: When something breaks, the message speaks to a programmer

- **Where:** Launch, a page that stops, a city that cannot be drawn
- **Steps:** Read shell.gd lines 110 to 189 and src/App.tsx line 119. I drew the three shell messages with the same label settings on a plain sky color, and set a load error in the page.
- **Picture:** [ours](evidence/wrapping_shell_messages.jpg). Done better: [Against the Storm: a message comes in the game's own frame with clear buttons](https://interfaceingame.com/wp-content/uploads/against-the-storm/against-the-storm-confirmation.png)
- **Score sheet:** point and score 12 (1). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** White letters with a black outline in Godot's stock font, off to the left on bare sky: The web view add-on did not load (godot_wry). The page's own error box has no button and stays in the middle.
- **The fix:** shell.gd status label: Inter 16 px, no outline, centered on a plain white box. That one change covers all messages. Then add the two buttons in src/App.tsx .load-error. The font file must also be copied by export-shell-godot.sh (see city2).
- **What the check found:** True, but the broken cases are rare. One of these labels is not rare: 'Loading the game's panels' uses the same look and shows at every start. That is the part worth doing first.

## Cause 8. All news shares one place and one look

### motion1: All news lands in one spot, in one color

- **Where:** Map and every page, top middle
- **Steps:** Load docs/many-players/saves/renew-cash.bwsave.json.gz and press Advance for 36 months, signing leases by hand. All 53 lines in the middle were the same plain bar. In the picture I replayed two lines word for word from that run, light and dark.
- **Picture:** [ours](evidence/motion_grey_line.jpg). Done better: [Against the Storm: one fixed list on the left edge, dark rows with a red, green or blue round icon](https://images.steamusercontent.com/ugc/15486134931643741757/E1B5A6F7C741216447985F29E9BF660855BBA258/)
- **Score sheet:** point and score 8 (1.5), 2 (2). **How loud, 1 to 5:** 5. **Job:** large
- **Why a stranger notices:** A tenant that filled a whole building goes bankrupt, and the notice looks exactly like 'Feb 2011, cash +$66K'. After a few months nobody reads the bar.
- **The fix:** Split the one toast slot in src/state/store.ts and Toast() in src/App.tsx by kind. (1) Lease signed, sold, bought, finished: card top right in LeaseToasts.tsx, 280 px, filled green head (var(--pos)) with a white word, 7 s. (2) Tenant left, payment taken by a lender, deposit lost: same card with a filled red head (#8f2416), 10 s, above the green ones. (3) At risk and Answer by: filled heads at the top of Open items, stay until solved; remove the red bar from the middle. (4) Cash for the month: '+$66K' beside Cash in the top bar for 1.6 s, no line. (5) Middle lane: only answers to the player's own press, one line, 3 s. Alike cards of one month join. At most 3 cards. Full table in the notes file.

### motion4: Tenants leave in silence and signed leases are plain white

- **Where:** Map, top right
- **Steps:** Late save the rich late game save (made with tools/late/rich.mjs, year 20), 45 buildings on auto lease. Advance 25 months.
- **Picture:** [ours](evidence/motion_lease_cards_bury_panel.jpg). Done better: [Against the Storm marks losses with a red round icon and good news with green or blue, in one list, so you can](https://images.steamusercontent.com/ugc/15486134931643741757/E1B5A6F7C741216447985F29E9BF660855BBA258/)
- **Score sheet:** point and score 8 (1.5), 10 (2.5). **How loud, 1 to 5:** 4. **Job:** medium
- **Why a stranger notices:** 27 signed leases got a card. 14 tenants left and not one got a card or a message, only a text row in Open items. Even four good cards at once are white on white, so good news has no color either.
- **The fix:** src/ui/LeaseToasts.tsx: (1) give each card a filled 24 px head, white on var(--pos), with the word 'Lease signed', 'Renewed' or 'Expanded'. (2) Compare the last game's holdings[].tenants with the new one's, as popsFor in src/ui/mapFacts.ts does, but by name and also when the building signed someone that month, and add a card with a head of #8f2416 and the word 'Tenant left': name, address, size, rent lost per year, why, and what share of the building is now empty. 10 s, above the green ones. (3) Leases the player signs use the same green card, not the middle line. (4) Over 3 in a month join: '4 leases signed, 10,264 sf'.

### first10: A tenant leaves in the first month and nothing says so

- **Where:** First month passing
- **Steps:** Town, seed 4242, base rate 10.28% game, buy 417 Bank St, Map, Advance once. The market is dealt at random each game.
- **Picture:** [ours](evidence/first_8b_month1_apartment_left.jpg). Done better: [Against the Storm: news and trouble have their own edge, icon and color, and each kind can be switched off](https://interfaceingame.com/wp-content/uploads/against-the-storm/against-the-storm-alerts.png)
- **Score sheet:** point and score 8 (2), 10 (3). **How loud, 1 to 5:** 4. **Job:** medium
- **Why a stranger notices:** One of four apartments emptied. Occupancy fell from 100% to 88% and income from $96K to $83K. The only news was a white strip, 'Feb 2000, cash +$11K', and a milestone box. The player learns of the first loss by luck, or by opening the building (first_8c_after_month1_building.jpg).
- **The fix:** src/ui/LeaseToasts.tsx: also read TenantMove of kind 'leave', and for flats compare the let count of each owned building with last month. Line: 'Moved out: 1 of 4 apartments, 417 Bank St, -$13K/yr'. One card a month at most. With a building card open, set the column 404 px from the right.
- **What the check found:** True for apartments: they get no news at all. Overstated for shops and offices: those do get a line. LeaseToasts has no data for a flat that empties, so changing that file alone does nothing. The corner is also where the building card sits. Same subject as the news half of ui3.

### ui3: Open items is a block of small grey text

- **Where:** City view with Open items
- **Steps:** Mid save, advance one month, press Decide later on the cards, look at the left stack at 1920x1080, then 1280x720.
- **Picture:** [ours](evidence/ui_open_items.jpg). Done better: [Against the Storm: alerts are one line each with a mark; ones that cannot be closed have no X; news sits elsew](https://interfaceingame.com/wp-content/uploads/against-the-storm/against-the-storm-hud-5.png)
- **Score sheet:** point and score 8 (2), 5 (2), 3 (2). **How loud, 1 to 5:** 4. **Job:** medium
- **Why a stranger notices:** One offer is seven facts at 12 px, wrapped over six lines in a column 145 px wide, while Snooze takes the space beside it. Offers to answer and plain notices have the same shape. The City and Market boxes below hold nothing to decide. At 1280x720 with a building card open about 66% of the screen is covered (ui_720_covered.jpg).
- **The fix:** src/ui/docket/OpenItems.tsx, Docket.tsx and docket.css: .docket-row in two columns (1fr auto). Line 1 at 14 px: tenant, building, due month. Line 2: one figure and the buttons, Sign solid. All other terms in the offer card, one click away. Snooze as a small plain button at the end of line 2.
- **What the check found:** True. But moving the facts to a hover breaks the wording rule that a hover only defines a term or explains a grey button, and Snooze only on hover cannot be reached by keyboard. It is also three findings in one: the boxes are the same thing as city4, the news the same as first10.

### motion6: Lease cards bury the open building and the page's X

- **Where:** Map with a building chosen, and any wide page
- **Steps:** Late save. Choose 513 Court St and press Advance until leases are signed. For the X: open Portfolio, press Advance (motion_lease_card_covers_close.jpg).
- **Picture:** [ours](evidence/motion_lease_cards_bury_panel.jpg). Done better: [Victoria 3 keeps news strips in their own column at the bottom right, away from the open window on the left](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/529340/5c1c7e53f8f05c984026bf58a7805d7c4d7782a0/ss_5c1c7e53f8f05c984026bf58a7805d7c4d7782a0.1920x1080.jpg)
- **Score sheet:** point and score 8 (1.5), 3 (2.5). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** Four cards lie over the price, Sell, Walk here and the X of the building you are reading. You see 'Sell' cut in half between two cards.
- **The fix:** hud.css after line 573: panel open and window 1400 px or wider, right: 404px. Panel open below that, or any page open: top auto, bottom 64px, the place the cards already move to when the red bar is up. MAX 3.
- **What the check found:** Cards do cover the open panel and the X of a page. right 404px works from about 1400 px wide only.

### motion7: The red alarm is missing after loading, then a month old

- **Where:** Map, top middle
- **Steps:** Load seize-free: no red bar, though four foreclosures and cash below zero are in Open items (motion_no_alarm_after_load.jpg). Press Advance: the bar comes, one month behind the list beside it.
- **Picture:** [ours](evidence/motion_stale_alarm.jpg). Done better: [Against the Storm changed its alerts so they show a state that is true now and stay until it ends](https://store.steampowered.com/news/app/1336490/view/5129083846339023204)
- **Score sheet:** point and score 8 (1.5). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** The bar says 8 payments missed and $717K due. The list next to it says 9 and $748K. The one alarm that must be right is the one that is wrong.
- **The fix:** src/ui/AtRiskBanner.tsx: add const reads = useNativeReads(); and put reads first in the useMemo list, as OpenItems.tsx and Docket.tsx do. Better with the new system: remove this bar and show its rows once, under a filled red head at the top of Open items, and turn the top bar's Open items button red on pages, where the bar is hidden today.

### motion8: One offer is told up to five times at once

- **Where:** Map with an offer card
- **Steps:** Late save, month 241 (Feb 2020). Press Advance until a renewal offer comes. For the count on the map bar see motion_waiting_pill.jpg (renew-cash, 1 yr).
- **Picture:** [ours](evidence/motion_told_three_times.jpg). Done better: [Football Manager 2024: one inbox holds the item, what needs an answer is marked, and that alone stops the cloc](https://community.sports-interactive.com/sigames-manual/football-manager-2024/inbox-and-news-r4956)
- **Score sheet:** point and score 8 (1.5), 3 (2.5). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** Ravenscroft's offer is the center card, the middle line, the first row of Open items, the Deals count and Next due. With more cards, 'N more waiting' also sits on top of the map buttons. It feels like nagging.
- **The fix:** src/state/store.ts advanceOne: when a center card opens for an item, leave that item out of the month line. Say why the clock stopped as the first row of Open items, not in the middle. src/ui/CardQueue.tsx: draw 'N more waiting' inside the card's head at the right, and delete the fixed box at hud.css 103. Correction: As written, with four places: leave the item out of the month line when its card opens, and draw 'N more waiting' inside the card's head.
- **What the check found:** The repeat is real, the number is one too high.

### sound6: What needs you and what is only news sound alike, or not at all

- **Where:** LOI, bid and alert cards, At risk bar, message lane
- **Steps:** renew-cash save: LOI cards, a renewal offer and a new central bank chair opened with no note. With Play on, every stop, from a loan 10 payments late to a letter, plays the same 440 then 330 Hz.
- **Picture:** [ours](evidence/sound_log.jpg). Done better: [Victoria 3's audio diary: interface sounds must tell urgency, type and importance (as read by the first round ](https://steamstore-a.akamaihd.net/news/externalpost/steam_community_announcements/4714731755412627155)
- **Score sheet:** point and score 8 (2), 11 (1). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** With three speeds and months flying by, ears are the only way to know a stop matters before reading it.
- **The fix:** Four families in Sounds.tsx, highest rank wins, one sound a month turn: needs you (two phone bells, once an item), signed (pen, then stamp https://freesound.org/people/I.fekry/sounds/470710/, CC0), move out or loss (falling two notes), news (one low vibraphone note, at most 1 in 5 s). Match them to the owner's asked for places: green lease card at the side, red move out card. The month tick stays silent.

### city4: Panels cover a third of the city, pages cover all

- **Where:** City at rest, with a card, with any page
- **Steps:** Mid save. At 1920x1080: rest, then click a building, then open its page. Repeat at 1280x720. The picture is the 1280x720 case; its map area is blank only because the city was off for that measurement.
- **Picture:** [ours](evidence/city_card720.jpg). Done better: [Frostpunk 2 keeps thin bars at the edges and lets the city fill the frame while a district is chosen](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1601580/4067317ba974c84492ae53d23f6a8457cad6434b/ss_4067317ba974c84492ae53d23f6a8457cad6434b.1920x1080.jpg)
- **Score sheet:** point and score 3 (2). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** The city is the best thing here and white boxes stand on it: 30.8% covered at rest and 38.9% with a card at 1920x1080, 44.9% and 63.8% at 1280x720. Any page hides the city completely.
- **The fix:** src/ui/MapRail.tsx: start only the City card folded, one line with Show, as Market does. In Open items keep Answer by and any notice about a loan, cash or a closing open; fold the rest under a count. Leave the left menu.
- **What the check found:** The numbers repeat. Overlaps with ui3. Two parts of the fix break rules: folding Notices hides a loan coming due, which DECLUTTER.md says must never be hidden, and the narrow menu is a rail of icons without words, which the top bar code calls a tried mistake.

### people6: Three tenants for one space come as three separate cards

- **Where:** Lease offer card
- **Steps:** Load renew-cash, go to Nov 2008, 56 Granby St. Mulberry Controls, Vandenberg Paint Works and Fairbairn Cut and Sew each open a card ('2 more waiting').
- **Picture:** [ours](evidence/people_lease_card.jpg). Done better: [Against the Storm: one speaker with one line, then the choices side by side, each with its own picture and but](https://eremitegames.com/wp-content/uploads/2022/04/UI-Improvements-Reputation-Bonus.jpg)
- **Score sheet:** point and score 7 (1), 9 (2), 8 (2). **How loud, 1 to 5:** 2. **Job:** medium
- **Why a stranger notices:** This is the most human choice a landlord has: who gets the space. It is shown as three forms, with the rivals as names in row six.
- **The fix:** When 'Same space wanted by' has names, open LoiGrid as the card, wider than 620 px. No new part to build.
- **What the check found:** 'No way to compare' is wrong: Deals already puts offers for one space side by side with the best figure in green. The three cards in a row are real.

## Cause 9. Big moments use the everyday form

### first5: The first purchase ends in one white line, and its milestone comes late

- **Where:** Closing a deal, then the next month
- **Steps:** Town, seed 4242, buy 309 Bay Ave, press Close, then Map, then Advance.
- **Picture:** [ours](evidence/first_8_month1.jpg). Done better: [Cities: Skylines II stops, blurs the city and shows a drawn town, a title and two buttons](https://images.ctfassets.net/u73tyf0fa8v1/H0zQbtbRCOyRdgw1fQMH1/f91788bd98a4657ef4a5f2b079c557a0/Unlocked_Milestone.jpg)
- **Score sheet:** point and score 9 (1), 11 (1). **How loud, 1 to 5:** 4. **Job:** small
- **Why a stranger notices:** 'Closed on 309 Bay Ave at $1.06M.' in a grey text strip for 3.8 seconds, with no sound (first_6_closed.jpg). A month later a 160 x 66 px box says 'Milestone, First purchase', with no address, over a street where the eye sees other buildings.
- **The fix:** Page only. On the firm's first closed deal: setPage('none') and one card, 520 px, bottom middle, title 24 px '309 Bay Ave', line 'First purchase, $1.06M. NOI $71K/yr', buttons Open building and Back to listings, with the milestone cue. Skip the deed1 flash in the page when that card was shown. Later purchases: only the sale cue.
- **What the check found:** True: one line, no sound, and the milestone comes a month late. Three small things are off. 'Earns $71K a year' breaks the wording rules. The delivery cue belongs to a finished building. No engine change is needed to stop the second flash, the page can skip it.

### motion10: Buying a building is one small grey line

- **Where:** Building page after closing
- **Steps:** renew-cash, month 107. Offer the asking price on 430 Bowery Ave, then press 'Close, $396K due'.
- **Picture:** [ours](evidence/motion_bought_grey_line.jpg). Done better: [Two Point Campus: the year end is a stage with an audience, one big headline figure and a row of awards, a loo](https://cdn.mos.cms.futurecdn.net/F9beE4MKXCWMcNbu3tsK46.png)
- **Score sheet:** point and score 9 (2), 11 (1), 10 (2.5). **How loud, 1 to 5:** 4. **Job:** medium
- **Why a stranger notices:** You spend $396K, a third of your cash, and get 'Closed on 430 Bowery Ave at $394K.' in the same bar as 'Saved'. No sound, no signed amount by Cash. Sale, finished tower and milestone cards look like forms too (motion_moments.jpg).
- **The fix:** In the store action that says 'Closed on ...': send it to the top right card with a green head 'Bought', address, price, and what it adds per year, with the sale cue from src/ui/Sounds.tsx. In src/ui/TopBar.tsx show '-$396K' in red beside Cash for 1.6 s. The page already turns to the building's own page, so no extra click. For the first building ever, use the big moment look with the building as the picture.

### moments4: Buying a building passes as one grey line

- **Where:** Closing page, then the building's page
- **Steps:** Save renew-cash, Market, 490 Highland Ave, Offer, accept, Close $158K due.
- **Picture:** [ours](evidence/moments_bought.jpg). Done better: [Two Point Campus: a step forward comes as a signed letter from a named person, with a picture of what you now ](https://cdn.mos.cms.futurecdn.net/rajiXsgPTmakCK7DKS7sik.png)
- **Score sheet:** point and score 9 (1), 7 (1), 11 (1). **How loud, 1 to 5:** 4. **Job:** medium
- **Why a stranger notices:** This is what the game is about. "Closed on 490 Highland Ave at $554K." sits at the top for about 4 seconds, with no sound, while the figures under it are still blank. The closing page has a large empty area under the left column, and no picture of the building is shown in the whole purchase. The loan that paid for it is not mentioned.
- **The fix:** First building ever: the big moment look over the city. All later ones: a corner card with the building's small picture, and stay on the building's page as today.
- **What the check found:** Real, and the same thing as motion10 and first5. Leaving the building's page for the city after each purchase would take away the next step (lease it, borrow on it).

### motion5: A foreclosure looks like a lease renewal, but quieter

- **Where:** Center card
- **Steps:** Load docs/many-players/saves/seize-free.bwsave.json.gz (month 99). Six cards come one after another: four 'Foreclosure filed', then two LOIs. The right half of the picture is from renew-cash.
- **Picture:** [ours](evidence/motion_foreclosure_vs_offer.jpg). Done better: [Against the Storm keeps red for danger only, so a threat never looks like an offer](https://images.steamusercontent.com/ugc/15486134931643741757/E1B5A6F7C741216447985F29E9BF660855BBA258/)
- **Score sheet:** point and score 9 (2), 8 (1.5), 7 (1.5). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** The worst news in the game is a white form with a grey button. The lease card beside it has the stronger button. The lender taking your building is one small grey line.
- **The fix:** modals.tsx: a filled red head (#8f2416, white words) only on notice of default, foreclosure and taken. Offers and leases keep the plain head. One lender, one month, one card with a row for each building.
- **What the check found:** A foreclosure stands on the same plain white card as a renewal. But a navy head on every offer spends the look that should mark danger. Same thing as moments3 and sound3.

### moments1: The card hides the building it celebrates

- **Where:** City map, month a building of yours is finished
- **Steps:** Real city, save renew-cash (Sandiford & Sons, Stanwich). Select 37 Sailmakers Row, press Watch site, Advance to Nov 2008. The site camera is already circling; the card lands on the building.
- **Picture:** [ours](evidence/moments_card_covers_building.jpg). Done better: [Football Manager 24: a goal is a small strip low on the screen with club mark, name and one fact, while the pi](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2252570/4cb9f481017ed9b00e797675aa506eb817759294/ss_4cb9f481017ed9b00e797675aa506eb817759294.1920x1080.jpg)
- **Score sheet:** point and score 9 (2), 3 (2), 4 (3). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** The one time the city has something to show, a white box sits in the middle of it. Only the foot of the building and its gold line can be seen.
- **The fix:** One place for moment cards. In src/ui/system/pages.css `.app .delivery-ceremony`: align to the bottom left of the map (left: rail width + 24px, bottom: 72px, no padding-top), background transparent, no click block outside the card. Use the same place for ExitCard and MilestoneFlash (src/ui/YearReview.tsx) and for the `delivered` kind of AlertModal (src/ui/panels/modals.tsx). While it shows, hide the left and right panels and call siteWatch.start(bbl) (src/godot/bridge.ts); on close call siteWatch.stop().

### moments2: Finishing your own building reads like a warning

- **Where:** Construction complete card (AlertModal, kind delivered)
- **Steps:** Save renew-cash, Advance to Nov 2008: 37 Sailmakers Row, 2 floors, 9,100 sf, is finished.
- **Picture:** [ours](evidence/moments_own_building_open.jpg). Done better: [Cities: Skylines II milestone: one headline, one picture, what you gained, two buttons](https://images.ctfassets.net/u73tyf0fa8v1/H0zQbtbRCOyRdgw1fQMH1/f91788bd98a4657ef4a5f2b079c557a0/Unlocked_Milestone.jpg)
- **Score sheet:** point and score 9 (1), 5 (2), 11 (1). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** It is told four times at once (two grey lines, an Open items row, a card) and none of them says it well. The card lists setbacks, contingency and a loan date and offers Mute completions. The good news, worth $5.11M against a cost of $2.30M, is only in a dimmed line. It is silent.
- **The fix:** src/ui/panels/modals.tsx AlertBody, kind `delivered`: title "37 Sailmakers Row is open"; one lead figure at 24 px, green or red, "+$2.81M over cost"; one row under it at body size "Cost $2.30M, value $5.11M, 0% leased"; buttons Leasing, Play the time-lapse (siteWatch.start(bbl, true)), Close. Move Mute completions to Settings. Drop the line from deliveryTold in src/state/store.ts and the month line's mention when this card shows. Sounds.tsx: play the delivery cue for it. The big card stays for the top five, as the owner decided; this one already exists and only changes its content.

### moments3: Losing a building looks smaller than a lease renewal

- **Where:** Taken by your creditors card, and Foreclosure filed card
- **Steps:** Save seize-free (Oldbury & Sons), open it: six cards in a row. Advance to May 2008: 347 Boilerhouse Ln is taken.
- **Picture:** [ours](evidence/moments_building_taken.jpg). Done better: [Frostpunk 2: bad news stands in the middle of a dimmed but visible city, with its own picture and shape, never](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1601580/ss_21886ea6b26b288b970cccbc3ef46ed4f3e0a256.1920x1080.jpg)
- **Score sheet:** point and score 9 (1), 11 (1), 8 (2). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** The worst thing that can happen comes in the same white box as a routine letter, with four rows of figures and no sound. The red bar that should shout is dimmed behind it. The foreclosure card before it leads with a dead grey button, Cure, $648K.
- **The fix:** src/ui/panels/MoneyCards.tsx kind `taken`: siteWatch.start(bbl) behind it, title "347 Boilerhouse Ln is gone", line "Taken by your creditors", one lead figure "$128K left to you", card in the shared low place; the building's gold line goes out after 2 s. One per month, the rest as rows in it. Drop the red bar and the line for that month. Sounds.tsx: one low note, heavy door, 1 s of quiet. Foreclosure filed: lead figure "$648K to stop it" in red, three rows, first button Open building, Cure only when it can be paid, all filings of a month on one card. Correction: Look as written. Join only the foreclosure filings, in DefaultNoticeModal; leave the join of taken cards as it is.
- **What the check found:** The plain look is real. Half of 'one per month' is there already; only foreclosure filings still come one card for each building. Same thing as motion5 and sound3.

### moments7: A big gain is the fifth row of a receipt

- **Where:** Sold card (ExitCard)
- **Steps:** Save renew-cash, sell 37 Sailmakers Row for $4.99M (gain $2.70M) and 205 Union St for $610K (loss $320K), Apr 2009.
- **Picture:** [ours](evidence/moments_sold_pair.jpg). Done better: [Football Manager 24 gives the result one large line and one small fact; the rest is a click away](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2252570/4cb9f481017ed9b00e797675aa506eb817759294/ss_4cb9f481017ed9b00e797675aa506eb817759294.1920x1080.jpg)
- **Score sheet:** point and score 5 (2), 9 (2), 11 (2). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** Eleven rows of the same size. More than twice your cost and a third of it lost look alike from a step away, and both play the same two bright notes.
- **The fix:** src/ui/YearReview.tsx ExitCard: under the title put one figure at the 24 px title size, "+$2.70M" green or "-$320K" red, and one line "to Barrowgate Realty, held 9.3 years". Keep three rows: Sale price, Multiple, IRR. The rest goes under Details, closed. src/ui/Sounds.tsx: when gain is below 0 play two falling notes instead of the bright pair.

### moments8: Breaking ground stops short of its own best scene

- **Where:** Build desk, then the map
- **Steps:** Save renew-cash, buy 178 Granby St, open the Build desk, press Break ground, $156K today. Then in the real city press Watch site after the next Advance.
- **Picture:** [ours](evidence/moments_ground_dug.jpg). Done better: [Cities: Skylines II keeps your city in view behind one framed announcement with its own picture](https://images.ctfassets.net/u73tyf0fa8v1/H0zQbtbRCOyRdgw1fQMH1/f91788bd98a4657ef4a5f2b079c557a0/Unlocked_Milestone.jpg)
- **Score sheet:** point and score 9 (2), 10 (2), 11 (1). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** The city already draws the pit, the fence and the digger, and a camera that circles them. The game tells you with a grey line and leaves Watch site as a small button you must find.
- **The fix:** src/state/store.ts `develop`, after focus(bbl, true): siteWatch.start(bbl). Replace the line "Construction started at ..." with the low strip for 5 s: "Ground broken at 178 Granby St", figures "Opens Jul 2010" and "$817K budget", button Stop watching. The clock is not stopped; moving the map ends it. Sound: two low notes, then the site for 3 s.

### moments9: A milestone is a tiny box with no picture

- **Where:** Milestone flash
- **Steps:** Forced in the store (Net worth $25M) on save renew-cash at 1280x720, dark; the lead's a shared still of this screen shows the same box on a tower.
- **Picture:** [ours](evidence/moments_milestone_forced.jpg). Done better: [Cities: Skylines II gives a milestone a drawn emblem, a number, a name and its reward](https://images.ctfassets.net/u73tyf0fa8v1/H0zQbtbRCOyRdgw1fQMH1/f91788bd98a4657ef4a5f2b079c557a0/Unlocked_Milestone.jpg)
- **Score sheet:** point and score 9 (2), 7 (1). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** It is smaller than a lease letter and could be a tooltip. It does not say which building did it or how many are left.
- **The fix:** src/ui/YearReview.tsx MilestoneFlash: move to the low left place, 360 px wide, small picture of the building that did it at the left (requestDeskCards; the firm's best building for net worth), title "Net worth $25M" at 24 px, under it "Milestone 9 of 22". Keep 4.2 s, the sound and no click. Correction: As written, without 'Milestone 9 of 22'.
- **What the check found:** Real in the code. The picture was forced, which is fair and said. 'Milestone 9 of 22' is one more figure than the test for words allows.

### sound3: Losing a building, or the whole game, is silent

- **Where:** Default, foreclosure and taken cards, game over page
- **Steps:** Load docs/many-players/saves/seize-free.bwsave.json.gz, press Advance four times, closing cards. I counted every note the page starts: none. Game over and goal missed: no cue in Sounds.tsx, and none started when I set them in the store.
- **Picture:** [ours](evidence/sound_foreclosure.jpg). Done better: [Victoria 3 events: the mix drops, an opening hit, a short music sting, one sound made for that event, then a l](https://clan.akamai.steamstatic.com/images/40579353/5c2380d99276aa017a531f2d842f02126250b9ef.png)
- **Score sheet:** point and score 9 (1.5), 11 (1). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** The worst thing that can happen looks and sounds like a letter. Players have lost buildings to notices they clicked past (AtRiskBanner.tsx says so).
- **The fix:** Sounds.tsx: three new cues. taken (a money card of kind taken): everything else drops 12 dB in 150 ms, one low piano note, a heavy door (https://freesound.org/people/kyles/sounds/406197/, CC0). risk (a new key in the At risk list): two rings of an old desk phone (https://freesound.org/people/mycompasstv/sounds/456433/, CC0), once an item, never again for the same key. over: the theme on one piano, 8 s, music and city off, only wind.

### sound4: Your own building opens without a sound

- **Where:** Construction complete card
- **Steps:** Load docs/many-players/saves/renew-cash.bwsave.json.gz, Advance to Nov 2008. The card 37 Sailmakers Row is complete opens: no note starts. In 11 months the only sound was the January chord.
- **Picture:** [ours](evidence/sound_log.jpg). Done better: [Cities: Skylines II gives building kinds their own sound, and its milestone screen stops play](https://colossalorder.fi/news/development-diary-12-sound-music/)
- **Score sheet:** point and score 9 (2), 11 (1). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** Years of building end in the same quiet card as a letter. The bell exists in the code but rings only for one of the five largest buildings in town, so most players may not meet it for years.
- **The fix:** Sounds.tsx: also play delivery when a new alert of kind delivered with a bbl comes up. The big card stays for the top five, as decided. Then use for all: full theme on piano, elevator bell (https://freesound.org/people/kyles/sounds/453980/), and for a top five about 30 people clapping (https://freesound.org/people/Breviceps/sounds/462362/), both CC0. Same step for a purchase that closes and ground broken: three notes, then pen and stamp.

### moments5: The year ends behind another card and vanishes

- **Where:** January, any year without a goal set
- **Steps:** Save renew-cash, have a contract in its last month (333 State St), Advance to Jan 2009. Answer the card; the year line is gone.
- **Picture:** [ours](evidence/moments_year_end_behind.jpg). Done better: [Two Point Campus closes each year with an awards evening: one large result, few figures, the prizes, an audien](https://cdn.mos.cms.futurecdn.net/F9beE4MKXCWMcNbu3tsK46.png)
- **Score sheet:** point and score 9 (2), 5 (3), 8 (2). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** A stranger will not know that a review exists. If they find it, it is headed only "2008" with four equal figures, and nobody says the good part: you grew 11.4% and the median firm 1.7%.
- **The fix:** App.tsx Toast(): do not run the timer while a card is up, as MilestoneFlash does. YearReview.tsx title: '2008: up 11.4%'. Do not open it by itself.
- **What the check found:** The line does time out unseen. Opening the review each January goes against the decided rule that the clock does not stop for routine.

### moments6: Going broke ends in a report with no name

- **Where:** Game over page
- **Steps:** Save creditor-clock (Reckless Realty, Harrport), let it run to Oct 2013.
- **Picture:** [ours](evidence/moments_game_over.jpg). Done better: [Papers, Please: one picture, one sentence, one button, before any figures](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/239030/ss_a9547568ea97e748880dd731ca5299fa7114578c.1920x1080.jpg)
- **Score sheet:** point and score 9 (2), 11 (1), 2 (2). **How loud, 1 to 5:** 2. **Job:** medium
- **Why a stranger notices:** Thirteen years end on a white page called Game over. The firm's name is not on it, the city is gone, nothing sounds, and the Perf button still stands in the corner.
- **The fix:** modals.tsx GameOverPage: title '<firm>, 2000 to 2013' in place of 'Game over', Restart from under the lead figures. The camera scene is a later extra.
- **What the check found:** The page itself has no name. A stranger does not lose in the first ten minutes, so it is late for a first impression.

### sound5: A sale at a loss plays the happy till

- **Where:** Sold card
- **Steps:** Play until a sale closes below cost, or set exitCards in the store to an exit at a loss: the page starts 1318.5 Hz then 1760 Hz, exactly as for a gain.
- **Picture:** [ours](evidence/sound_sale.jpg). Done better: [Against the Storm: the sound tells how bad the event is before you read it](https://store.steampowered.com/news/app/1336490/view/4836332027655999497)
- **Score sheet:** point and score 11 (1), 5 (3). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** The card says Loss in red while the game rings a cash register. It feels like nobody listened to it.
- **The fix:** Sounds.tsx, the exitCards line: read the exit (game.exits[i]); if price is below basis play a new cue saleLoss: G4 then E4 (392, 330 Hz), 0.5 s each, gain 0.045, sine. Keep sale for gains. Later: old till for a gain (https://freesound.org/people/clubmydia+/sounds/584168/, CC0), the drawer shutting from the same file for a loss.

## Cause 10. Every page draws its own charts, tables, figures and boxes

### ui7: The building card breaks its main price over two lines

- **Where:** Building card
- **Steps:** Mid save, click 2 Post Office Sq or 25 Merrow St, any size, light or dark.
- **Picture:** [ours](evidence/ui_card.jpg). Done better: [Football Manager 24 player page: the worth is also a range, set on one line in a small plate beside the face](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2252570/ce6e4238dd12ec17f43ad48882f7a72f8e10cddf/ss_ce6e4238dd12ec17f43ad48882f7a72f8e10cddf.1920x1080.jpg)
- **Score sheet:** point and score 5 (2.5). **How loud, 1 to 5:** 4. **Job:** small
- **Why a stranger notices:** '$3.73M to' on one line and '$4.21M' on the next, both at 24 px, looks like text that did not fit. The address breaks too ('2 Post Office / Sq') because three small figures sit beside it. All three buttons weigh the same, so there is no clear next step.
- **The fix:** GlanceCard.tsx: put a class on the figure that is a range and give that one grid-column 1 / -1 and white-space nowrap in cleanup-building.css. Move the three small figures under the address. Open building is solid only when the card has no Make offer.
- **What the check found:** True on every building opened. But :first-child is the wrong hook: on land cards the first figure is Land $/sf and the range comes second. A card for sale already has a solid Make offer, so a second solid button breaks the one solid button rule.

### charts2: Building types change color from page to page

- **Where:** City > Markets, City > Competitors > a firm, a building's Leasing page
- **Steps:** Mid save renew-cash.bwsave.json.gz. City > Markets > Land shows apartments green, retail rust. City > Competitors > any firm shows apartments purple, retail orange. Open an own building: sage and tan.
- **Picture:** [ours](evidence/charts_palettes.jpg). Done better: [Cities: Skylines II: one legend color per thing, and the city itself wears the same colors](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/949230/d4d026f575a122df399763c566cecaa625cc41be/ss_d4d026f575a122df399763c566cecaa625cc41be.1920x1080.jpg)
- **Score sheet:** point and score 5 (2), 6 (2.5), 2 (2). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** One click apart, green apartments turn purple. It looks like two people made two pages.
- **The fix:** Keep one table in src/data/types.ts and write the --cls-* names from it. Delete the copies in today.css, CompetitorCards.tsx and CompsSheet.tsx. Leave BanksDesk.tsx. The hues are the owner's call.
- **What the check found:** Real: one building type has several colors. The file named is wrong, and two of the uses cannot read a CSS name.

### charts3: A building's History chart looks like another program

- **Where:** Own building > More > History
- **Steps:** Late save, own tower 1000020001, More > History, then In-place rent. At 1280x720 the type shrinks.
- **Picture:** [ours](evidence/charts_history.jpg). Done better: [Victoria 3, company Statistics tab: six charts, one grid, one type size, one line weight](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/529340/46994093243bf46a6d786ac66604829a76db0de4/ss_46994093243bf46a6d786ac66604829a76db0de4.1920x1080.jpg)
- **Score sheet:** point and score 6 (1.5). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** The axis says $95.21, $47.61, $0.00. No printed chart has that. The type is larger than anything round it, a line runs through Acquired Jan 2003, and Jan 2020 hangs alone at the bottom.
- **The fix:** src/ui/panels/file/History.tsx lines 60 to 135: drop the fixed 640x300 drawing that is stretched; draw at the real width as why/Career.tsx does, use round ticks, 12 px --text-3 labels, the --accent-bright line at 2 px, and put Acquired in an event row under the plot like Bought on Record.

### charts4: A healthy loan is drawn in the color of loss

- **Where:** Own building > Debt > Balance to maturity; also Debt bars and Sell
- **Steps:** Mid save, own building 1001220002, click the Debt card, open Balance to maturity. Then the Value card, What you keep.
- **Picture:** [ours](evidence/charts_loan.jpg). Done better: [Victoria 3 budget: green is money in, red is money out, and the same on every page](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/529340/67b8a722d24c05abe47444df64ad6201f893678d/ss_67b8a722d24c05abe47444df64ad6201f893678d.1920x1080.jpg)
- **Score sheet:** point and score 5 (2). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** The loan sits far under its limit, yet the chart is red with a pink fill, as if something is wrong. The real limit line above it is the same red. On the same building the loan is also salmon and grey.
- **The fix:** src/ui/panels/file/Debt.tsx line 561: color var(--neg) to var(--text-3). Use --text-3 for the loan in the Debt bars and in What you keep, and --accent-bright for equity. Keep red for the limit line only. Full list of colors with two meanings is in the notes file.

### charts5: Loans due by year is not to scale

- **Where:** Capital > Debt > Next 3 years
- **Steps:** Late save, click Capital, Debt, Next 3 years, scroll to Loans due by year.
- **Picture:** [ours](evidence/charts_wall.jpg). Done better: [Victoria 3 budget: bars show true shares, each with its figure, and a few fixed colors](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/529340/67b8a722d24c05abe47444df64ad6201f893678d/ss_67b8a722d24c05abe47444df64ad6201f893678d.1920x1080.jpg)
- **Score sheet:** point and score 6 (2), 5 (2). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** $21.70M is drawn nearly as long as $37.09M, 2030+ holds $3.96M and is empty, the tracks end at four different places, and four colors have no key: 2.35x is grey beside a green 1.46x.
- **The fix:** src/ui/rollups/MaturityWall.tsx and rollups.css: remove min-width 48px on .wall-seg and fit-content on .wall-bar, set min-width 2px, hide the figure in a piece narrower than 44 px and show it on hover, give the amounts one fixed column so all tracks end together, draw all pieces --text-3 and only a failed test --neg, with a one line key: Red: below the lender's test. Fill 2030+ too. Correction: As written, but do not move the figure to a hover: leave it out of narrow pieces, and keep each piece at least 8 px so it can be pressed.
- **What the check found:** Measured, wrong by a third. The hover part breaks word rule 8 in STYLE_GUIDE.md.

### charts6: The Max LTV bars show the wrong length

- **Where:** City > Markets > Capital markets
- **Steps:** Mid save, City > Markets > Capital markets, card Max LTV beside Loan rate. The late save shows it as well.
- **Picture:** [ours](evidence/charts_ltv.jpg). Done better: [Victoria 3 World Market: a small bar under each figure, all on one scale from a clear centre line](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/529340/e6423f50207833933907cd175292783044ef386e/ss_e6423f50207833933907cd175292783044ef386e.1920x1080.jpg)
- **Score sheet:** point and score 6 (2), 5 (2.5). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** 25% beside 79% should be a third as long. It is a stub of 9 px beside 95 px. The chart next to it is right, so the eye sees that one of them lies.
- **The fix:** src/ui/panels/markets/MarketBars.tsx lines 21 and 48: flexGrow: p.v becomes flexGrow: p.v * 1000. A flex-grow below 1 fills only that share of the bar, so 0.25 is drawn as 0.25 of 0.25.

### charts7: Words and dots sit on top of each other

- **Where:** Market cycle, demand legend on the map, Lending standards
- **Steps:** Mid save, City > Markets > Today, open Lending, prices and forced sales for Market cycle; late save the same at 1280x720. Map with the Demand layer on for the legend ([charts_demand.jpg](evidence/charts_demand.jpg)). Capital > Lenders for Lending standards.
- **Picture:** [ours](evidence/charts_collide.jpg). Done better: [Cities: Skylines II: a short legend with few steps and free space round each word](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/949230/d4d026f575a122df399763c566cecaa625cc41be/ss_d4d026f575a122df399763c566cecaa625cc41be.1920x1080.jpg)
- **Score sheet:** point and score 6 (2). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** A dot covers Tighter, another covers Looser, the legend reads Top 30%Top 20%Top 10% in one string, and a line runs through Normal.
- **The fix:** src/ui/panels/markets/Clock.tsx: put Tighter and Looser under the axis line outside the plot, on a row of their own below it (y = H + 14, with H grown by 18), not at H/2 - 4. DemandKey.tsx: print five labels only (Low, 25%, 55%, Top 20%, High), the rest on hover. Chart.tsx bands: draw the band's name at the right end with a --surface-1 outline 3 px wide. Correction: Drop the middle labels of the Demand key for good. The other two parts as written.
- **What the check found:** Words on dots are real in all three. Moving labels to a hover breaks word rule 8.

### charts8: Line charts look like the default of a chart library

- **Where:** City > Markets, every line chart; Market > Land
- **Steps:** Mid save, City > Markets > Capital markets, light and dark. For the same data drawn twice: Market > Land and City > Markets > Land ([charts_landtwice.jpg](evidence/charts_landtwice.jpg)).
- **Picture:** [ours](evidence/charts_shared.jpg). Done better: [Victoria 3, company Statistics tab: one line per small chart, one grid, so nothing tangles](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/529340/46994093243bf46a6d786ac66604829a76db0de4/ss_46994093243bf46a6d786ac66604829a76db0de4.1920x1080.jpg)
- **Score sheet:** point and score 6 (2.5), 2 (2). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** Six lines tangle in 75 px, the last value is never printed, tan dotted grid and tan labels match nothing else on the page, and in dark six cream dots pile up at the end.
- **The fix:** src/ui/Chart.tsx lines 146 to 154, 202, 214 to 216, 310 to 334: grid 1 px solid var(--border), labels var(--text-3), no upright axis line, 2 px line, 3 px end dot with no halo, last value 12/600 at the end, shading only when the axis starts at zero. More than four lines become small charts side by side on one scale. Point Market > Land at the same chart as City. The whole style is in the notes file.

### charts9: Three table styles, two on one page, no chart

- **Where:** Leasing > Expiring; also Portfolio, Capital, Rankings
- **Steps:** Late save, click Leasing, then Expiring. Compare the top table with Lease expirations below it. Portfolio row 37 Sailmakers Row in the mid save shows the two minus colors ([charts_signs.jpg](evidence/charts_signs.jpg)).
- **Picture:** [ours](evidence/charts_tables.jpg). Done better: [Football Manager 2024: one table style on every screen, and color bands on numbers that mean the same everywhe](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2252570/ce6e4238dd12ec17f43ad48882f7a72f8e10cddf/ss_ce6e4238dd12ec17f43ad48882f7a72f8e10cddf.1920x1080.jpg)
- **Score sheet:** point and score 6 (2.5), 5 (2.5), 7 (1.5). **How loud, 1 to 5:** 3. **Job:** large
- **Why a stranger notices:** Grey heads in a box above, black heads with no box below. Leases by year is the first thing one would draw, and it is a table. In one Portfolio row a loss of $43K is black and a loss of $3.6K is red.
- **The fix:** One table style: head 32 px, rows 32 px, 48 with a second line (ui10's figures). Leave the Rollover chart for later.
- **What the check found:** Real, and the same thing as ui10. The two findings give two different head heights (28 and 32), so one must be picked. The new Rollover chart is an extra.

### ui5: Six equal cards open every building's page

- **Where:** A building's page
- **Steps:** Late save, open 513 Court St, 1920x1080. Same on a vacant lot (ui_bought.jpg).
- **Picture:** [ours](evidence/ui_six_same_cards.jpg). Done better: [Victoria 3 budget: one figure (+661) large at the top, all other figures as plain rows with no boxes](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/529340/67b8a722d24c05abe47444df64ad6201f893678d/ss_67b8a722d24c05abe47444df64ad6201f893678d.1920x1080.jpg)
- **Score sheet:** point and score 5 (2), 2 (2). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** A row of six boxes of 259x87 px, 8 px apart, each with a grey label, a 24 px figure and a grey note, is the best known dashboard template. No figure leads, the real building comes third, and 'To do: None' gets a box of its own.
- **The fix:** src/ui/panels/file/file.css: one frame round the row, 1 px dividers, no gap. Value stays 24 px, the others 16 px. Underline the door word at the right of each cell (.pf-vital-door), since the cell loses its own box.
- **What the check found:** True, and it does break the owner's own four figures rule. But each box is a button. Without a border nothing says it can be pressed, and the style guide asks for a box or an underline on what can be pressed.

### ui8: Deals: boxes inside a box, and the wrong thing leads

- **Where:** Deals
- **Steps:** My save afterbuy.bwsave.json (three offers), Deals, 1920x1080.
- **Picture:** [ours](evidence/ui_deals_boxes.jpg). Done better: [Capitalism Lab: each firm has a mark and a face at the left of its row, then its figures in fixed places](https://www.capitalismlab.com/wp/wp-content/uploads/2017/07/corp-list-new-1s-1000x445.jpg)
- **Score sheet:** point and score 5 (2), 7 (1.5), 2 (2). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** A dashed frame holds two white cards that hold grey chips, the known look of a quick template. The largest words are '4,120 sf, 4.4 yr'. What decides it, the rent, is 16 px, and who is asking is 12 px. The same offer has another shape in Open items and a third in the card that pops up (ui_offer_twice.jpg).
- **The fix:** src/index.css line 2096: .loi-same loses its border and padding, the sentence above stays, with a line under the group. LoiCard: tenant name to 16 px in the first line, rent against market to 20 px. Changing the order of LoiHero (LoiNegotiate.tsx line 169) needs the owner's word.
- **What the check found:** The dashed frame is a box round boxes, which DECLUTTER.md bans. But LoiHero is not in DealsPage.tsx, and its own comment says size and term come first on purpose. The finding does not mention that. The frame also shows which offers cancel each other, so the grouping must stay.

### ui10: Four desks, four different tables

- **Where:** Portfolio, Leasing, Market, Capital
- **Steps:** Mid save, open the four desks in turn at 1920x1080 and compare the table heads and first rows.
- **Picture:** [ours](evidence/ui_four_tables.jpg). Done better: [Football Manager 24: every list on the page shares one row height, one head style and one side space](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2252570/ce6e4238dd12ec17f43ad48882f7a72f8e10cddf/ss_ce6e4238dd12ec17f43ad48882f7a72f8e10cddf.1920x1080.jpg)
- **Score sheet:** point and score 6 (2.5). **How loud, 1 to 5:** 3. **Job:** medium
- **Why a stranger notices:** Going from desk to desk feels like changing programs. Heads are 33, 24, 32 and 26 px tall. Side space is 12, 8, 12 and 0 px. Two tables are white in a frame, two lie bare on beige. Names are plain, dotted or underlined. The Columns button is in a new place on each.
- **The fix:** One rule for .tbl-book, .nx-dt-table, .mkt-tape and .debt-loans in one file: head 32 px, 12 px grey words on --surface-2; rows 32 px, or 48 px with a second line; white ground; 1 px frame; 12 px side space; names plain with an underline on hover; Columns always at the right end of the filter row. Then delete the old rules from cleanup-capital.css, cleanup-leasing.css, cleanup-market.css and cleanup-portfolio.css. Correction: As written, except the names: plain where the whole row can be pressed, a solid underline where only the name can (Loans, Leasing tenants). No dotted ones, those mean a glossary term.
- **What the check found:** The numbers are right and the style guide asks for one table. One part of the fix hides something: where only the name can be pressed, a plain name with an underline on hover no longer looks pressable.

### city9: Top figures and map bar jump sideways

- **Where:** Top bar and map bar, any click
- **Steps:** Mid save. Open a building, Portfolio, back to the city. Watch Cash and the map bar. The picture stacks the same bar from five moments.
- **Picture:** [ours](evidence/city_topbar_jump.jpg). Done better: [Cities: Skylines II keeps its bars in one fixed place, whatever is chosen or opened](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/949230/d4d026f575a122df399763c566cecaa625cc41be/ss_d4d026f575a122df399763c566cecaa625cc41be.1920x1080.jpg)
- **Score sheet:** point and score 10 (2), 12 (3). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** Money is the one figure you look for by place, and it sits anywhere from 381 to 475 px across. The box that pushes it says '2 Highland Ave' with no arrow and no word Back, so it reads as the title of where you are, not where you came from. Then the map bar slides 202 px when you choose a building.
- **The fix:** shell.css .app .nav-back: width 150 px, and 72 px at 1439 px and under. declutter.css: at 1701 px and wider give .map-controls the carded left value at all times, so it never moves and never meets a card.
- **What the check found:** Numbers repeat. First half is the same thing as ui9. For the bar: a tall card may reach down to it, and then the centered bar runs 58 px under the card. At 1280 a 150 px box drops Available credit, I tried it.

### charts1: Net worth chart cuts off its own last number

- **Where:** City > Record, Net worth
- **Steps:** Load the rich late game save (made with tools/late/rich.mjs, year 20), click City, then Record. Look at the right end of the line. Same at 1920x1080 and 1280x720.
- **Picture:** [ours](evidence/charts_clip.jpg). Done better: [Victoria 3, company Statistics tab: every figure has its own fixed space beside the plot, nothing is cut](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/529340/46994093243bf46a6d786ac66604829a76db0de4/ss_46994093243bf46a6d786ac66604829a76db0de4.1920x1080.jpg)
- **Score sheet:** point and score 6 (3), 5 (3). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** It is the proudest picture in the game and its key figure reads $150.47 and half an M.
- **The fix:** src/ui/why/Career.tsx line 41: change R = 64 to R = 84. The text needs 8 px gap plus 62 px.

### charts10: Twenty four green lines that say nothing

- **Where:** City > Industries
- **Steps:** Late save, City > Industries, column Sales, 12 mo.
- **Picture:** [ours](evidence/charts_spark.jpg). Done better: [Victoria 3 World Market: every row's small bar shares one scale, so the odd one stands out at a glance](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/529340/e6423f50207833933907cd175292783044ef386e/ss_e6423f50207833933907cd175292783044ef386e.1920x1080.jpg)
- **Score sheet:** point and score 6 (2), 5 (2.5). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** Every line climbs the same way, so +1.1% looks like +4.1%. The small percent floats above the row's other figures.
- **The fix:** src/ui/BizSheet.tsx line 20 Spark, as used by the Industries page: one low and high for the whole column, start each line at 100, 1.5 px --text-3, --neg only when the 12 months are down, and align the percent to the row's baseline at 14 px. Then use this one part in place of kit/Figure.tsx line 56 and vitals/Spark.tsx.

### art8: The chosen option is drawn six different ways

- **Where:** Setup, property page, Build desk, Market, map bar
- **Steps:** Late save: open 513 Court St, see Space (black fill) and Apartments (black frame) on one page; Build desk step strip; Market tabs and filters; the bar under the map.
- **Picture:** [ours](evidence/art_chosen_styles.jpg). Done better: [Two Point Campus keeps one family of buttons and headers across its panels](https://cdn.mos.cms.futurecdn.net/ordHM6ise3frKEmfsPv7dn.png)
- **Score sheet:** point and score 2 (2), 6 (2.5). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** Nobody names it, but each page feels made by someone else. You have to learn again what on looks like.
- **The fix:** Give .pf-seg-btn.on, .who-seg .seg-btn.on and .hs-seg-btn.on the look of .app .seg-btn.on. Leave the step strip and the conversion cards. Build.tsx: rx 3 on the three labels.
- **What the check found:** The lines are right and the looks do differ on one page. Two corrections: there are three pills, not two, and they are labels on the drawing, not choices. The Build desk step strip shows steps, a different job from pick one of these.

### motion9: Screens jump about while they fill

- **Where:** Market page, top bar, left column
- **Steps:** renew-cash: open Portfolio, then Market. The first picture shows Portfolio's tabs (Returns to date, Concentration, Sales record) on Market. Then press Advance on the map (motion_two_beats.jpg).
- **Picture:** [ours](evidence/motion_market_opens.jpg). Done better: [Against the Storm: a new alert adds a row to a fixed column](https://images.steamusercontent.com/ugc/15486134931643741757/E1B5A6F7C741216447985F29E9BF660855BBA258/)
- **Score sheet:** point and score 10 (2.5), 2 (2). **How loud, 1 to 5:** 2. **Job:** small
- **Why a stranger notices:** Another page's tabs flash up and the table slides. Every top bar figure moves up to 65 px sideways when the Back button's word changes. After each month 'Jobs:' goes blank and the list drops down.
- **The fix:** RightPanel.tsx line 207: key={page} on SectionNav. shell.css .nav-back: one fixed width (see ui9). CycleDigest.tsx line 59: keep the last word until the new one is in.
- **What the check found:** Wrong tabs, moving Cash and a blank 'Jobs:' are all real. The first fix is longer than needed. The Back button part is the same as ui9 and city9.

## On their own

### motion2: The word Pause vanishes when you press Play

- **Where:** Top bar
- **Steps:** Any save, light theme. Click Play and leave the mouse on the button.
- **Picture:** [ours](evidence/motion_pause_invisible.jpg). Done better: [Two Point Campus: the speed buttons at the bottom right keep their signs readable at all times, and the one in](https://www.videogameschronicle.com/files/2022/08/two-point-campus-pic4.jpg)
- **Score sheet:** point and score 10 (2), 12 (2). **How loud, 1 to 5:** 4. **Job:** small
- **Why a stranger notices:** The most used control in the game goes blank at the moment you use it. It reads as broken.
- **The fix:** src/ui/system/shell.css, after line 267, add: .app .advance-btn.advance-play-on:hover:not(:disabled), .app .advance-btn.advance-play-on:active:not(:disabled) { color: #fff; background: color-mix(in srgb, var(--pos) 88%, #000); border-color: var(--pos); }

### motion3: An empty Loading box opens before each offer

- **Where:** Offer card, center
- **Steps:** Load renew-cash, press 1 yr or Next decision until an LOI comes. It also shows on opening the save: press Portfolio at once and two Loading words stand on screen (motion_two_loadings.jpg).
- **Picture:** [ours](evidence/motion_one_year_press.jpg). Done better: [Victoria 3: finished strips and a bronze needs you medal at the edge](https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/529340/5c1c7e53f8f05c984026bf58a7805d7c4d7782a0/ss_5c1c7e53f8f05c984026bf58a7805d7c4d7782a0.1920x1080.jpg)
- **Score sheet:** point and score 10 (2), 2 (2). **How loud, 1 to 5:** 3. **Job:** small
- **Why a stranger notices:** A big white box with one grey word dims the whole city, then changes size and fills. Blank loading boxes are on the list of things people call thrown together.
- **The fix:** src/state/nativeReads.ts useCardWait: keep the backdrop visibility hidden while the card waits, still counted as the open card for keys, and after half a second set a late mark that shows Loading as today. No opacity animation.
- **What the check found:** The empty box is real. The fix aims at the wrong mark: offer cards put data-waiting on the backdrop itself, and data-owed is only used by pages. Going from opacity 0 also breaks the rule that nothing arrives invisible.

## Dropped, and why

- **sound7**, Buttons, tabs and panels never make a sound. The finder says silence on buttons can be argued, and good desk games do go without. The part about Sign, Buy and Build lives on in sound4 and sound6.
- **first4**, You pay $1M for a building you have not seen. Same thing as ui1. The fault is true and big, but this fix puts the turning 3D viewer back on the page the owner took it off, and the finding read that file and does not say so. ui1 makes the same point, names the decision and offers a still picture. Keep ui1, drop this one.
- **ui9**, The top bar jumps sideways on every page. Same thing as the first half of city9. The jump is real. The fix takes the place name off the button, which the code does on purpose (name the place, not the route), and puts it in a hover, which the wording rules do not allow for facts.
- **art1**, White panels outshine the city; dark looks like the game. The numbers hold (34, not 35). What follows is a choice: the finding itself says a sensible director could keep light, and names a good rival that does. ui2 and art2 remove much of the glare in light. If the owner wants dark, art3 or first9 must land first.
- **art9**, No panel carries anything from the city. Same thing as ui4. The gap is real, but this fix brings a second face, uses green for something that is not a gain, and all capitals make long addresses wider, which was not tried. ui4 does the job inside the rules but one.

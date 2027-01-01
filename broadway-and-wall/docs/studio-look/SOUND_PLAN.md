# Sound: what plays, what is silent, and the plan

Nobody here can hear. Everything under "What the game has today" and after it is from before it was built: from the code, from counting the notes the page starts while I played, and from license pages I opened.

## As built
Player: `prototypes/street-block/godot/sound.gd`. When each short sound plays: `src/ui/Sounds.tsx`. Files and who made them: `prototypes/street-block/godot/sound/` and its `sources.json`, cut by `tools/make-sounds.py` there. Checks: `test/sounds.mjs`, `tools/check-sound.gd`. New look only: with Settings, Look, Before the six old notes play as they did.

Where it differs from the plan below:
- **No button clicks, no news note, no sound for breaking ground.** A sound is for something that happened to you, at most one a month turn.
- **8 pieces of music, not 14**: one for the title page, two or three for each kind of market. A piece never comes again until two others have played. While walking the music is turned down, not off.
- **One street and one building site at a time**, no ship horn, no phones, no press room. The short notes are two real vibraphone chords tuned to each other, in place of a piano theme.
- **Files are in the repository**, 21 MB, so a build never waits for another site.
- **Behind another window** it goes quiet when neither the game's window nor its panels have the keyboard. Seen only in a test here: it needs one try on Windows.
- Freesound's files are the site's own high quality previews; the originals need an account there.

Nobody has listened to any of it yet. Loudness and pitch were measured, and the recordings were searched for speech.

## What the game has today
Zero sound files. Zero sound nodes in Godot. Six cues made of sine and triangle notes in `src/ui/Sounds.tsx`, one On/Off switch in Settings, General.

| Cue | When (as coded) | Notes | Length | Peak |
|---|---|---|---|---|
| milestone | milestone banner; also when Sounds is switched on | C5 E5 G5 C6 rising, 90 ms apart, sine | 0.9 s each | 0.060 (-24 dB) |
| delivery | your building, only if one of the town's five largest | G4+G5, then C5+C6 at 0.22 s, sine | 1.6 s | 0.066 and 0.060 |
| sale | a sale card opens | E6, A6 at 0.11 s, triangle | 0.35 and 0.6 s | 0.054 |
| year | January | C4 E4 G4 together, sine | 1.4 s | 0.033 each |
| pause | Play stops by itself, for any reason | A4, E4 at 0.12 s, sine | 0.25 and 0.35 s | 0.036 |
| error | any refused action (136 places) | E3, triangle | 0.3 s | 0.054 |

Attack 12 ms, no master volume, no limiter, no repeat limit (five refusals start five notes at once), no stop when the window is behind another.

## Silent today, though the seven games would sound
Start screen, setup, loading. The city: traffic, parks, water, sites, cranes, demolition, rain, snow, walking. Every button, tab, panel. Buying (the first one gets the milestone), closing a loan, signing a lease, listing, breaking ground. LOI cards, bids, broker offers, letters. At risk. Foreclosure filed, building taken, tenant bankrupt, bank failure, market shock, new central bank chair. Your own building opening, unless it is a top five. Goal met, goal missed, fund closed. Game over. Proof: [the log](evidence/sound_log.jpg) (11 healthy months: one chord; 4 months of foreclosures: nothing).

A sale at a loss plays the same two bright notes as a sale at a gain.

## The plan
**Who plays what.** New `sound.gd` in Godot, added by `shell.gd`, with buses Master, City, Music, Notices, Moments. `Sounds.tsx` keeps watching the store but sends `{t:"snd", id}` over the bridge. Five click sounds stay in the page (base64, under 60 KB) so a press answers at once. Files in `assets/sound`, fetched like the CC0 textures, copied by `export-shell-godot.sh`. Ogg at about 112 kbps: 14 tracks near 40 MB, city beds near 10 MB.

**Settings.** New tab "Sound", also on the start screen beside Video settings: Master 80, Music 50, City 70, Interface 60, and "Play in the background" Off.

**Window behind another.** Fade to silence in 400 ms, music pauses in place, back in 600 ms. Trap: the panels are a WebView2 child window, so a click on a panel may look like lost focus. Ask Windows for the front window through `BwEngine`; do not trust `NOTIFICATION_APPLICATION_FOCUS_OUT` untested.

**City sound.** Layers by camera distance (`city.gd dist`, 4 to 2600 m). Each starts at a random point.
| Layer | Heard | Driven by | Source, all CC0 |
|---|---|---|---|
| High bed | from 250 m, full at 900 m | distance | [Brooklyn rooftop, M train](https://freesound.org/people/SpliceSound/sounds/369891/) 22:39 |
| Street | full under 120 m, gone at 500 m | cars near (`flow.gd`) | [Busy New York street](https://freesound.org/people/quantumriver/sounds/552120/) 5:03, quiet blocks [East Village](https://freesound.org/people/overmedium/sounds/660952/) 6:35 |
| Building site | nearest 3 within 450 m | `sites.gd` | [Site on 14th St](https://freesound.org/people/overmedium/sounds/660970/) 3:32 |
| Park | under 300 m, April to September | park polygons, month | [Spring birds, New Jersey](https://freesound.org/people/steaq/sounds/548383/) 2:00 |
| Water | near shore | water polygons | [Lapping water](https://freesound.org/people/SoundsLikeYukon/sounds/758708/) 0:41; every 4 to 9 min [Queen Mary 2 leaving New York](https://freesound.org/people/skitchscharff/sounds/252865/) |
| Rain | any height | `sky` precipitation | [Rain in a street](https://freesound.org/people/Dominik_W/sounds/398593/) 1:00 |
| Winter | November to March | `sky` month, snow | [Winter wind in town](https://freesound.org/people/Garuda1982/sounds/720976/) 2:22; snow lowers the street 6 dB and dulls it |

A page open over the city: city down 8 dB and dulled, like a closed window, 400 ms. Do not tie this to the bridge's `pause`: it flips at every Advance and would pump. Cut out words people say in the recordings: CC0 does not cover their voices.

**Music.** 14 tracks: 1 title, 5 good times, 5 even, 3 hard times, picked by the market phase. Small jazz group (piano, bass, brushes, vibraphone), no singing, 60 to 105 beats a minute. After each track 60 to 150 s of city only. No track again until 8 others played. No music while walking. Never starts within 5 s of a notice. First track 20 s after the first view.
- Studio way: one composer, one five note theme in the title, the stings and the tracks, bought outright. This is the only thing on this page that makes it sound like itself.
- Until then: [incompetech](https://incompetech.com/music/royalty-free/licenses/), CC BY 4.0, by its own list: Cool Vibes (83), Smooth Lovin (75), Samba Isobel (95), Jazz Brunch (100), Past Sadness (72), I Knew a Guy (75), Night on the Docks. Used in many videos, so some players will know them. Skip Local Forecast and Lobby Time.

**Buttons and notices.** Rank wins: one sound a month turn, the highest.
| Family | Sound | Source | Limit |
|---|---|---|---|
| Click, tab, close | dry tick, under 60 ms, -30 dB | Kenney click, tick, close | 60 ms |
| Signed (lease, loan, contract) | pen stroke then [stamp](https://freesound.org/people/I.fekry/sounds/470710/) | [pen](https://freesound.org/people/Froey_/sounds/818441/) | 1 a month turn |
| News | one low vibraphone note | VCSL | 1 in 5 s |
| Needs you | two bells of an [old desk phone](https://freesound.org/people/mycompasstv/sounds/456433/) | | once an item, never twice |
| Money in | [old till](https://freesound.org/people/clubmydia+/sounds/584168/), 0.6 s | | sales, payouts only |
| Money out | drawer shut, from the same file | | over 5% of cash |
| Refused | Kenney error, soft | | 400 ms |

The month tick stays silent (owner's call).

**Ten big moments.** Victoria 3's recipe: rest drops 12 dB in 150 ms, one hit, a 2 to 4 s sting, one real sound, back in 1.2 s.
| Moment | Sting (piano, VCSL) | Real sound |
|---|---|---|
| Purchase closes | theme, 3 notes | pen, stamp |
| Ground broken | low, 2 notes | site, 3 s |
| Your building opens | full theme | [elevator bell](https://freesound.org/people/kyles/sounds/453980/), [30 people clap](https://freesound.org/people/Breviceps/sounds/462362/) |
| Sale at a gain | theme, rising | till |
| Sale at a loss | theme, falling, no till | drawer |
| Building taken | one low note | [heavy door](https://freesound.org/people/kyles/sounds/406197/) |
| Market shock | low chord, music stops 30 s | phones, many |
| Goal or milestone | theme, major (missed: unfinished) | clap for a goal |
| Year end | clock chord, tubular bell | ship horn |
| Game over | theme on one piano, 8 s, then only wind | winter bed |

**Checking without ears.** Log `SOUND id` in Godot; one test plays each moment and expects one id. Measure files with ffmpeg `ebur128`: music -24 LUFS, city -30, stings -16. The owner must do the last pass.

## Licenses I read
| Source | Says | Credit line |
|---|---|---|
| [CC0](https://creativecommons.org/publicdomain/zero/1.0/) (Freesound files above, [VCSL](https://github.com/sgossner/VCSL)) | commercial use, no permission | No |
| Kenney Interface Sounds, [copy with license](https://github.com/Calinou/kenney-interface-sounds) | CC0 | No |
| [Sonniss GDC](https://sonniss.com/gameaudiogdc) | commercial, unlimited projects, for life; not resold as sounds, no AI training | No |
| [Pixabay](https://pixabay.com/service/terms/) | commercial, not alone; may be AI made, check the label | No |
| [incompetech](https://incompetech.com/music/royalty-free/faq.html) | CC BY 4.0, credits screen in the settings menu is fine; paid license without credit | Yes |
| [Scott Buckley](https://www.scottbuckley.com.au/library/using-this-music/) | CC BY 4.0 | Yes |
| [HoliznaCC0](https://freemusicarchive.org/music/holiznacc0/public-domain-lofi) | CC0, 57 lo-fi tracks | No |
| Freesound others | BY needs credit; NonCommercial never | varies |
| Musopen | site refused us; do not use before reading each recording | unknown |

The game has no credits page. It needs one before any CC BY track.

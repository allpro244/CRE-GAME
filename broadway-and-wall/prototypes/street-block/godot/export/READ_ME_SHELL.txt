Broadway & Wall - the game's panels over the Godot city (prototype)

Unzip everything into one folder (GodotPanelsTest.exe needs godot_wry.dll beside
it), then double-click GodotPanelsTest.exe. Windows may warn that the program is
unrecognised (it is not signed): click "More info" then "Run anyway".

It starts a new game in Rookwich (the same town as the city test) with the
game's own top bar, rail and desks drawn over the Godot city.

  On the city        wheel zoom, left-drag pan, right-drag orbit, WASD move, Q/E turn
  Click a building   the game selects it (yellow) and its file opens as usual
  Double-click       opens the building's property file
  Land / Demand      the lens buttons colour the city in 3D
  Rows in desks      clicking a property in a list flies the camera to it
  Buildings you own  outlined in blue
  F3  frame counter     F11  full screen on / off

What to look for: do the panels sit cleanly over the city, does the mouse go to
the right place (panels vs city), does the game feel as quick as in the browser.
It needs Microsoft Edge WebView2, which Windows 10/11 already have.

The engine in Rust: each month runs in the game's own native engine (Rust).
To play the months in the page's TypeScript instead, start it from a command prompt as
  GodotPanelsTest.exe -- --ts-engine
Add --ipc-log to print the messages.

Graphics benchmark (about 10-15 minutes)
Click delay: Clicks.cmd moves and clicks the mouse itself. Hands off until DONE (20 minutes at most).
Use Extract All first. For a first look double-click Short.cmd (a few minutes each of graphics and months).
In the extracted folder double-click Benchmark.cmd for graphics (10-15 minutes)
and Speed.cmd for months, years and panels (about 15 minutes).
Great City / Metropolis runs on the native engine at Low through Ultra.
Keep the game in front and the mouse off it. Send bench-<date>.zip after DONE or INCOMPLETE.

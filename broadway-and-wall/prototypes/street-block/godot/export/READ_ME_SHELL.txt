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

The engine in Rust (a test): start it from a command prompt as
  GodotPanelsTest.exe --native-engine
(or GodotPanelsTest.exe -- --native-engine). The month then runs in the game's
own native engine instead of the page. Add --ipc-log to print the messages.

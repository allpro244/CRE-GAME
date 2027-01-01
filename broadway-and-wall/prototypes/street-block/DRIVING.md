# Driving

In street view the player walks up to a car, gets in, drives anywhere the streets go, and gets out. It is a look only:
nothing here reaches the simulation, and nothing is filed or stepped while nobody is near a car.

| File (`godot/`) | What it does |
|---|---|
| `drive.gd` | getting in and out, which car, the keys, the fixed steps, drawing, cars left about the town |
| `car_body.gd` | one car's motion: tires, springs, engine, brakes |
| `car_kinds.gd` | each kind's real figures, with their sources |
| `car_walls.gd` | what stands in the way, how high the street is, free ground to stand on |
| `drive_camera.gd` | the eye: behind, beside, and from the seat |
| `life_drive.gdshader` | the same look as parked and moving cars, with wheels that turn, steer and ride; `_in` is the cabin, `_under` the dark below |

`city.gd walk_step` hands `drive.gd` every frame first. `streets.gd take_car` empties a parked car out of every list it is
drawn from (two to four lists a car) in the frame the driven one appears, by writing its row on the card.

## Keys

`F` get in and out, `W` `S` or the arrows gas and brake (S standing still is reverse), `A` `D` steer, `Space` handbrake,
`V` the seat and back, `R` puts the car back on the nearest free lane, wheel nearer and further. Walking keys are in `HERO.md`.
While a card, the map or another window has the cursor and no key is down, the car brakes and stands.

The page sends `walkRide` (F) and `walkReset` (R); Godot answers `ride {ask}`, the line to press F for, or `ride {on, mph}` in a car.

## How it stays smooth

- The body steps 240 times a second whatever the frame rate, and a frame draws between the last two steps. The same hands
  give the same path to the last digit at 30, 60, 97 and 240 frames a second.
- The camera is placed after the car in every frame, and every ease in it is a true exponential.
- What stands on the streets is filed a square (150 m) at a time, at most 0.5 ms a frame (1 ms above 90 km/h), up to 180 m ahead.
- One car is drawn as a speck before the eye for a second and a half when street view begins, so the card has the shaders
  ready before the first is got into. Making a car takes about 0.5 ms, in the frame F is pressed.
- The eye leaves the player's shoulder when F is pressed and is behind the car when the person is in the seat: one glide,
  over low cars and round walls.

Work a frame, one thread of the cloud computer, at 60 frames a second: 0.38 ms in the middle and 1.2 ms at most in World
City (9,996 lots, 12,030 parked cars), the same as in the smallest town. A frame at 60 has 16.7 ms.

## Why not Godot's own

Godot 4.8's `VehicleBody3D` was tried beside this model on both of its engines (Jolt and GodotPhysics), with the same car and town.

- It was steady, went the same way at every frame rate, and never passed a wall in 36 runs. Those are not the reason.
- It has no tire curve: grip is one flat cap, with no loss under load, no wheel spin, no lock-up, no gears. A slide starts
  and ends like a switch. Its page says it is not meant for realistic driving
  (docs.godotengine.org/en/4.8/classes/class_vehiclebody3d.html).
- Brakes are a push per tick: one setting stopped the car in 117, 59 or 29 m at 60, 120 or 240 ticks a second.
- At the default friction it rolls over.
- At 240 ticks it took 0.66 to 0.79 ms a frame against 0.22 for this model, both before walls.
- It needs the whole town loaded as fixed bodies: about 0.4 s and 58 MB, paid even when nobody drives, and more bodies
  than Jolt's default limit of 10,240.

This model cannot roll over or leave the street, because it has no such motion. That is a choice: no launch, no car on its roof.

## Checks

`tools/check-drive.gd` (parts `car`, `walls`, `frames`, `eye`, `town`, `odd`, `random`; no arguments runs all of them in about two
minutes). Run `town` under a card to see what is really drawn:

    xvfb-run -a godot --path /tmp/godot-dev --rendering-method forward_plus --script "$PWD/tools/check-drive.gd" -- parts=town

The page's half is in `test/page-walk.mjs`.

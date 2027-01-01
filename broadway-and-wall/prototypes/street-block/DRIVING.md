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
| `flow_live.gd` | the traffic that reacts: brakes, waits, goes round, is run into, and finds its way back to the clock |
| `people.gd` | who leaps clear, who walks round a car that stands in their way, and the driver who gets out |
| `life_drive.gdshader` | the same look as parked and moving cars, with wheels that turn, steer and ride; `_in` is the cabin, `_under` the dark below |

`city.gd walk_step` hands `drive.gd` every frame first. `streets.gd take_car` empties a parked car out of every list it is
drawn from (two to four lists a car) in the frame the driven one appears, by writing its row on the card.

## A car in the traffic

A moving car has no memory: where it is comes from the clock (`loops.gd`, `flow.gd`). One that has something in its way comes *off the
clock*: `flow_live.gd` keeps where it is and hands that to the same shader, in the same row with the same paint. Nothing
else about it changes, so it cannot be there twice.

- **Taking one.** `F` near a moving car: the driver brakes at up to 7.5 m/s2 and stops. In the frame it stands, the traffic's
  car goes (`take`) and the driven one is made in its place, with its model and paint. The driver gets out on the left, or
  on the right if the player stands there, and walks off. Those of its platoon behind close the gap. `F` again or walking off lets it go.
- **What it does.** It follows what is ahead (Treiber's intelligent driver), stops 2 m behind it, or 5 m behind what will not
  move, and after 2.5 s goes round if the other side is free: its whole way is tried first against walls, kerbs, cars and who comes. It
  keeps to the lamps, and nobody goes round a queue at one. Two that meet nose to nose: one backs up, at most twice. With no way
  round it waits. Later than the clock, it drives a quarter over the street's pace until it is back, or is the clock's again while nobody sees it.
- **How far.** All this holds within 200 m of the eye, for 256 cars at most. With more, the farthest goes back to the clock.
- **Months.** The page holds the town's life while a month runs. It goes on while the player is at a car or has traffic about him.
- **Run into,** it slides with its tires locked at 0.7 g, by its mass, against walls and others. After 2.5 s it drives on. Turned
  across the road it stays while it is seen. A parked car, and one the player left, do not give way.
- **People** see a car coming 1.15 s before it is there and leap to the side that is free. A group goes apart. Each stands a moment, and
  walks back. Nobody can be inside the car: whoever still would be is moved out of it in that step. A cyclist hops aside the same way,
  or brakes. Whoever has a car standing before them walks round its corners, or turns back where there is no way.
- **Left about:** a car from the traffic stays where it is left. Past 40 the farthest goes back, out of sight.

While somebody drives, the crowd is laid round the car and the way it goes, 110 m wide, and new ones come only where nobody looks.

## Keys

`F` get in and out, or stop a car in the traffic, `W` `S` or the arrows gas and brake (S standing still is reverse), `A` `D` steer, `Space` handbrake,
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
  over low cars and round walls. The view turns by way of the car, so it stays in the picture, and no faster than 4.5 radians a second.

Work a frame, one thread of the cloud computer, at 60 frames a second: 0.38 ms in the middle and 1.2 ms at most in World
City (9,996 lots, 12,030 parked cars), the same as in the smallest town. A frame at 60 has 16.7 ms.
The traffic that reacts adds 0.13 ms in the middle and 0.46 at 99%, with 7 cars off the clock, and 0.5 to 0.8 ms in a jam of 30.
Car, traffic and people together take 1.3 ms in the middle and 2.0 at 99%. With nothing in the street the traffic's part is one comparison a frame.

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

`tools/check-drive.gd` (parts `car`, `walls`, `frames`, `eye`, `town`, `odd`, `random`, `traffic`, `take`, `people`, `jam`; no arguments runs all
of them; the last four want the crowd's figures, `tools/bootstrap.sh`). Run `town` under a card to see what is really drawn:

    xvfb-run -a godot --path /tmp/godot-dev --rendering-method forward_plus --script "$PWD/tools/check-drive.gd" -- parts=town

The page's half is in `test/page-walk.mjs`.

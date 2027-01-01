# The eye while driving (drive.gd holds one and places it every frame, after the car).
#
# As on foot (walk_camera.gd), the view always points exactly where the mouse says, from straight down to straight up, and
# only the place it looks from changes. Looked at on the level it is behind the car, further back and wider the faster it
# goes. Looking up, it comes down low beside the car and the car fades, so nothing stands before the buildings and the sky.
# From the seat it is the driver's own eyes. The view turns with the car, and swings back behind it once the mouse has been
# still for REST seconds and the car is moving; never while the player looks up.
#
# Every ease here is a true exponential, so the picture is the same at 30 frames a second and at 240.
extends RefCounted

const Walk := preload("res://walk_camera.gd")
const REST := 1.2                # seconds the mouse is left alone before the view goes back
const UP := 0.2                  # radians: looking up more than this is looking up
const LEVEL := -0.1              # and how far down it looks from behind
const FOV := 70.0                # across the picture, standing and at FAST
const FOV_FAST := 82.0
const FAST := 35.0               # m/s
const SKIN := 0.3
# metres behind the middle and up, by the kind of car, and how far down it looks. Over the roof of a high one it sees the back of a car
# standing 12 m ahead, about as far as it brakes at 45 km/h.
const PLACE := {"car_truck": [13.5, 6.1, -0.19], "car_mixer": [14.0, 5.9, -0.19], "car_bus": [17.5, 6.4, -0.17],
	"car_suv": [6.7, 2.35, LEVEL], "car_taxi": [6.8, 2.6, LEVEL], "car_van": [7.6, 3.1, -0.12]}
const SEDAN := [6.1, 2.15, LEVEL]

var city
var walls                        # car_walls.gd
var first := false               # from the driver's seat
var zoom := 1.0
var eye := Vector3.ZERO
var shown := 1.0                 # how much of the car is drawn

var _heading := 0.0              # the way the view is carried round with the car
var _nose := 0.0                 # the car's own way, a frame ago
var _first := 0.0
var _back := 6.0
var _fov := FOV
var _reach := 1.0
var _reach_to := 1.0
var _hand := -1.0                # which side of the car it comes down on: -1 the left, towards the middle of the road
var _hand_to := -1.0
var _ground := 0.0
var _pull := 0.0                 # the pull of speeding up, in g, eased
var _v := 0.0
var _up := 0.0                   # how far down beside the car it is
var _joined := false             # the player got in and has not turned the view since
var _since := 0.0
var _turn := 0.0


static func level(model: String) -> float: return PLACE.get(model, SEDAN)[2]


static func _soft(rate: float, delta: float) -> float:
	return 1.0 - exp(-rate * delta)


func begin(car, joined := false) -> void:
	_joined = joined
	_since = now()
	_turn = 0.0
	_heading = car.body.yaw
	_nose = _heading
	_first = 1.0 if first else 0.0
	_back = _want_back(car, 0.0)
	_fov = FOV
	_reach = 1.0
	_reach_to = 1.0
	_ground = car.drawn.origin.y
	_pull = 0.0
	_v = car.body.forward
	_up = Walk.raised(city.walk_pitch)
	shown = 1.0


# the mouse wheel: nearer or further
func wheel(nearer: bool) -> void:
	zoom = clampf(zoom * (0.9 if nearer else 1.0 / 0.9), 0.7, 2.5)


func _want_back(car, speed: float) -> float:
	var at: Array = PLACE.get(car.model, SEDAN)
	return float(at[0]) * zoom * (1.0 + 0.16 * clampf(speed / FAST, 0.0, 1.0)) + 0.3 * clampf(_pull, -1.0, 1.0)


# the way the camera wants to face: where the car goes more than where it points, once it goes
func _way(body) -> float:
	var nose: float = body.yaw
	if body.forward < 2.0 or body.v.length() < 2.0: return nose
	var going := atan2(-body.v.x, -body.v.y)
	return nose + wrapf(going - nose, -PI, PI) * 0.6 * smoothstep(2.0, 5.0, body.forward)


func place(car, solids: Array, delta: float, snap := false) -> void:
	var body = car.body
	var pose: Transform3D = car.drawn
	var yaw_now := atan2(pose.basis.z.x, pose.basis.z.z)
	var down := level(car.model)
	var speed: float = body.v.length()
	# ---- which way
	var was := _heading
	var seat_was := _first
	_first = (1.0 if first else 0.0) if snap else move_toward(_first, 1.0 if first else 0.0, delta * 4.0)
	var to := yaw_now if first else _way(body)
	if snap: _heading = to
	elif _first >= 1.0: _heading = yaw_now                  # (in the seat the view is fixed to the car)
	elif first:                                             # (on the way there it goes with the car, and what it lags by goes)
		_heading = yaw_now - wrapf(_nose - _heading, -PI, PI) * (1.0 - _first) / maxf(1.0 - seat_was, 1e-4)
	else: _heading += wrapf(to - _heading, -PI, PI) * _soft(4.0, delta)
	_nose = yaw_now
	if not snap: city.yaw = wrapf(city.yaw + wrapf(_heading - was, -PI, PI), -PI, PI)
	# just got in, the view comes round behind the car by itself, unless the player turns it
	if _joined and (looked_at() > _since or city.walk_pitch > UP or _first > 0.0): _joined = false
	if _joined and not snap:
		_turn = minf(_turn + delta, 1.0)
		var k := _soft(5.0 * _turn, delta)
		city.yaw = wrapf(city.yaw + wrapf(_heading - city.yaw, -PI, PI) * k, -PI, PI)
		city.walk_pitch = lerpf(city.walk_pitch, down, k)
		if absf(wrapf(_heading - city.yaw, -PI, PI)) < 0.02: _joined = false
	var still: float = now() - looked_at()
	if still > REST and city.walk_pitch < UP and body.forward > 1.5:        # (backing up, the player looks back)
		var k := _soft(2.6 * smoothstep(REST, REST + 0.5, still), delta)
		city.yaw = wrapf(city.yaw + wrapf(_heading - city.yaw, -PI, PI) * k, -PI, PI)
		city.walk_pitch = lerpf(city.walk_pitch, -0.06 if first else down, k)
	var yaw: float = city.yaw
	var pitch: float = clampf(city.walk_pitch, -Walk.LOOK_LIMIT, Walk.LOOK_LIMIT)
	# ---- how far back, how wide
	if delta > 0.0 and not snap: _pull = lerpf(_pull, clampf((body.forward - _v) / delta / 9.81, -1.5, 1.5), _soft(2.5, delta))
	_v = body.forward
	_back = _want_back(car, speed) if snap else lerpf(_back, _want_back(car, speed), _soft(3.0, delta))
	_up = Walk.raised(pitch) if snap else lerpf(_up, Walk.raised(pitch), _soft(14.0, delta))
	var fov := lerpf(lerpf(FOV, FOV_FAST, clampf(speed / FAST, 0.0, 1.0)), FOV_FAST, _up)
	_fov = fov if snap else lerpf(_fov, fov, _soft(3.0, delta))
	_ground = pose.origin.y if snap else lerpf(_ground, pose.origin.y, _soft(7.0, delta))       # (a kerb is felt in the car, not in the picture)
	# ---- where from: behind it, or low beside it
	var high: float = float(car.k["high"])
	var behind := Vector3(sin(yaw), 0, cos(yaw))
	var middle := Vector3(pose.origin.x, _ground, pose.origin.z)
	var over := middle + Vector3(0, high + 0.25, 0)
	var rise: float = float(PLACE.get(car.model, SEDAN)[1]) * lerpf(1.0, zoom, 0.5)
	var low := minf(pitch, 0.0)
	var orbit := middle + Vector3(0, lerpf(rise, high * 0.5 + 0.6, clampf((down - low) / 1.2, 0.0, 1.0)), 0) + behind * _back * cos(low - down) + Vector3.UP * -sin(minf(low - down, 0.0)) * _back
	var side := Vector3(pose.basis.x.x, 0, pose.basis.x.z).normalized()
	if _up < 0.08:
		# the side it will come down on: the one it is over already, else the one with more room
		var on := behind.dot(side) * _back
		if absf(on) > 1.5: _hand_to = signf(on)
		elif walls: _hand_to = -1.0 if _room(middle, side, -1.0, car, solids) + 0.15 >= _room(middle, side, 1.0, car, solids) else 1.0
	_hand = _hand_to if snap else move_toward(_hand, _hand_to, delta * 5.0)
	var beside := middle + Vector3(0, 1.0, 0) + side * _hand * (float(car.k["wide"]) * 0.5 + 0.8) - Vector3(pose.basis.z.x, 0, pose.basis.z.z) * 0.3
	var want := orbit.lerp(beside, _up)
	var from := over.lerp(middle + Vector3(0, 1.0, 0), _up)
	var hard := 1.0
	if walls:
		# (low beside the car a parked one counts as a wall does; from behind, the eye goes over it)
		hard = walls.clear(from, want, solids, SKIN, walls.OVER)
		if _up > 0.1: hard = minf(hard, lerpf(1.0, walls.clear(from, want, solids, SKIN, 0.9), smoothstep(0.1, 0.5, _up)))
		var soft := hard
		# a look at both sides, and at where it will be in a moment, sees a corner coming
		for a in [-0.3, -0.15, 0.15, 0.3]:
			soft = minf(soft, lerpf(walls.clear(from, from + (want - from).rotated(Vector3.UP, a), solids, SKIN, 2.4), 1.0, absf(a)))
		if _joined:                     # (and where it is swinging to, as he gets in)
			for part in [0.25, 0.5, 0.75, 1.0]:
				soft = minf(soft, walls.clear(from, from + (want - from).rotated(Vector3.UP, wrapf(_heading - city.yaw, -PI, PI) * part), solids, SKIN, 2.4))
		var on := Vector3(body.v.x, 0, body.v.y) * 0.25
		soft = minf(soft, walls.clear(from + on, want + on, solids, SKIN, 2.4))
		# (eased twice, so that it sets off gently)
		_reach_to = soft if snap else lerpf(_reach_to, soft, _soft(26.0 if soft < _reach_to else 6.0, delta))
		_reach = soft if snap else lerpf(_reach, _reach_to, _soft(22.0 if _reach_to < _reach else 8.0, delta))
		_reach = minf(_reach, hard)
	eye = from.lerp(want, _reach)
	if walls: eye.y += walls.lift(eye, solids) * (1.0 - smoothstep(0.3, 0.7, _up))
	# ---- from the seat
	if _first > 0.0:
		var seat: Vector3 = pose * (car.k["seat"] as Vector3)
		eye = eye.lerp(seat, smoothstep(0.0, 1.0, _first))
	elif walls: eye.y = maxf(eye.y, walls.height(eye.x, eye.z) + 0.35)
	city.cam.global_transform = Transform3D(Walk.look(yaw, pitch), eye)
	city.cam.fov = _fov
	# ---- the car out of the way
	var gone := smoothstep(0.35, 0.75, _up) * (1.0 - _first)
	var d := pose.affine_inverse() * eye
	var out := Vector3(maxf(absf(d.x) - float(car.k["wide"]) * 0.5, 0.0), maxf(d.y - high, 0.0), maxf(absf(d.z) - float(car.k["long"]) * 0.5, 0.0)).length()
	gone = maxf(gone, (1.0 - smoothstep(0.15, 0.6, out)) * (1.0 - _first))
	shown = 1.0 - gone


# how much of its place beside the car is clear
func _room(middle: Vector3, side: Vector3, hand: float, car, solids: Array) -> float:
	var a := middle + Vector3(0, 1.0, 0)
	return walls.clear(a, a + side * hand * (float(car.k["wide"]) * 0.5 + 1.2), solids, SKIN, 0.9)


# a test's own clock (seconds), and when it last turned the view; below 0 the real ones
var clock := -1.0
var looked := -10.0
func now() -> float: return Time.get_ticks_msec() / 1000.0 if clock < 0.0 else clock
func looked_at() -> float: return city.walk_looked if clock < 0.0 else looked

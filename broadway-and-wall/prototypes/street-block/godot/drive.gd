# DRIVING: walk up to a car in street view, get in, drive anywhere the streets go, and get out again. (DRIVING.md)
#
# city.gd makes one of these when street view begins and hands it every frame (step). On foot it only looks which car the
# player is facing. Taken, a car leaves the list it was drawn from in the same frame that it becomes a real one: a body
# of its own (car_body.gd) at a fixed step, the walls and kerbs round it (car_walls.gd), a camera (drive_camera.gd), and a mesh with
# wheels that turn. It stays where it is left. A look only: nothing here reaches the simulation.
extends Node3D

const Body := preload("res://car_body.gd")
const Kinds := preload("res://car_kinds.gd")
const Walls := preload("res://car_walls.gd")
const Eye := preload("res://drive_camera.gd")
const LM := preload("res://life_meshes.gd")
const Layers := preload("res://layers.gd")

enum { FOOT, TO_DOOR, IN, DRIVE, STOPPING, OUT }

const REACH := 2.6               # metres from a car's side that it can be got into
const DOOR := 0.5                # from its side to where a person stands at the door
const SIT := 0.5                 # seconds from the door to the seat, and back
const GLIDE := 0.9               # seconds the eye takes from over the shoulder to behind the car
const LOOK_S := 0.1              # how often the nearest car is looked for, on foot
const FILE_US := 500             # microseconds a frame for filing what stands on the streets ahead
const MOST_LEFT := 40            # cars left about the town; past that the furthest goes back to where it was parked
# the inner and outer side of each model's wheels, metres from its middle
const TYRES := {"car_sedan": [0.665, 0.935], "car_suv": [0.69, 0.975], "car_taxi": [0.725, 0.995], "car_van": [0.745, 1.02],
	"car_truck": [0.62, 1.2], "car_bus": [0.94, 1.295], "car_hatch": [0.625, 0.895]}


class Car:
	var model := "car_sedan"
	var paint := Color.WHITE
	var k := {}
	var body                            # car_body.gd
	var home := []                      # the place it was parked at (streets.gd cars_near)
	var node: Node3D
	var mat: ShaderMaterial
	var drawn := Transform3D()          # where it is drawn this frame
	var solid                           # what others meet of it once it is left (car_walls.gd)
	var circles := []                   # and what a walker does (hero.gd)
	var blanket := 1.0
	var settle := 0.0                   # seconds it still rocks after it is left, and the part of a step that is over
	var acc := 0.0
	var lit := false
	var cabin: Node3D                   # what is seen from the seat


var city
var hero
var state := FOOT
var car: Car = null                  # the one being driven, got into or out of
var left: Array = []                 # those left about the town
var walls := Walls.new()
var eye := Eye.new()
var near := {}                       # the car the prompt is for: {at, yaw, model, paint, home or car}
var held := {}                       # keys held by a script (checks, pictures): "gas", "brake", "left", "right", "hand"
var script_ := Callable()            # or a script asked before every step: (the body, how many steps so far)
var solids: Array = []               # what stands near the car
var knocks := 0                      # times it has hit something, and the hardest in m/s (checks)
var hardest := 0.0
var step_us := 0                     # this frame's work (checks)
var said := {}                       # what the page was last told

var acc := 0.0
var _t := 0.0                        # seconds in this state
var _look_t := 0.0
var _round := []                     # the cars near by, looked up as the player walks
var _round_at := Vector2.INF
var _round_t := 0.0
var _at := Vector2.INF               # where `solids` was gathered, and how many steps ago
var _age := 0
var _way := []                       # the walk to the door
var _door := Vector2.ZERO
var _seat_side := -1.0
var _from := Transform3D()           # the eye when it began to glide
var _from_at := Vector3.ZERO         # and where the car was then
var _from_fov := 70.0
var _glide := 1.0
var _glide_s := GLIDE
var _good := []                      # the last place it stood free of everything
var _veiled: Car = null              # the car just left, while the eye may still be in it
var _clamp_to := 1.0
var _clamp := 1.0                    # how much of its way from the person or the car a gliding eye may go
var _warm: Car = null
var _square: PlaneMesh
var _steps := 0


func begin(c) -> void:
	city = c
	hero = c.hero
	walls.begin(c)
	eye.city = c
	eye.walls = walls
	said = {}
	_on_foot()
	for o in left: _stand_in_way(o)
	for o in left:
		if _in_box(Vector2(hero.pos.x, hero.pos.z), o, 0.3): hero.move_to(hero.pos)
	# one car, a speck before the eye for a moment: the card has its shader ready before the first is got into
	if _warm == null:
		_warm = _make("car_sedan", Color.BLACK)
		_warm.cabin.visible = true
		_warm.node.reparent(city.cam, false)
		_warm.node.transform = Transform3D(Basis.from_scale(Vector3.ONE * 0.0001), Vector3(0, -0.6, -2))
	_warm_t = 0.0


# on foot, and every car is looked for afresh
func _on_foot() -> void:
	state = FOOT
	near = {}
	_round_at = Vector2.INF
	_look_t = LOOK_S


# street view ends: whoever is in a car leaves it where it is
func leave() -> void:
	if car != null:
		if state in [IN, DRIVE, STOPPING]:
			car.body.v = Vector2.ZERO; car.body.w = 0.0
			hero.pos = Vector3(car.body.p.x, 0.0, car.body.p.y)
		_park()
	if hero:
		hero.veil = 1.0
		hero.visible = true
	_on_foot()
	_veiled = null
	if _warm != null: _warm.node.queue_free(); _warm = null
	_tell({})
	walls.forget()
	for o in left:
		_show(o, 1.0)
		hero.drop_circles(o.circles)
		o.solid = null; o.circles = []


# The same town is about to be built again (shell.gd _apply_city: a lot was split). Whoever drives stands beside the car
# until it is there; then every car left about it leaves its parking place once more.
func town_goes() -> void:
	leave()
	for o in left: o.settle = 0.0
	walls.streets = null; walls.world = null


func town_stands() -> void:
	var streets = city.world.streets if city.world else null
	for o in left:
		if o.home.is_empty() or streets == null: continue
		var was: Vector3 = o.home[4].origin
		o.home = []
		for e in streets.cars_near(Vector2(was.x, was.z), 0.5):
			if e[0] == o.model: o.home = e; streets.take_car(e); break
	if city.walking: begin(city)


# the town itself goes: so do the cars
func forget() -> void:
	for o in left + ([car] if car != null else []): o.node.queue_free()
	left = []; car = null; solids = []; _round = []; _veiled = null
	_on_foot()
	if hero: hero.veil = 1.0
	_tell({})
	walls.forget()


func driving() -> bool:
	return state in [IN, DRIVE, STOPPING]


# does anything of it move? (with the clock stopped the city is drawn a few times a second: shell.gd)
func moving() -> bool:
	return state != FOOT and (state != DRIVE or city.walk_hold or not city.walk_paged or car.body.speed() > 0.1)


# ------------------------------------------------------------------ every frame

# true: this frame was a car's (the walker and his eye rest)
func step(delta: float) -> bool:
	var t0 := Time.get_ticks_usec()
	if _warm != null: _cool(delta)
	_t += delta
	var used := true
	match state:
		FOOT:
			used = false
			_look_about(delta)
			_rock(delta)
			_unveil()
		TO_DOOR: _walk_up(delta)
		IN: _sit_down(delta)
		DRIVE, STOPPING: _drive(delta)
		OUT: _climb_out(delta)
	step_us = Time.get_ticks_usec() - t0
	return used


# the key, and the line on the screen: in or out
func use() -> void:
	match state:
		FOOT:
			if not near.is_empty() and hero.state == hero.GROUND and _there(near): _take(near)
		TO_DOOR:                                   # (changed their mind)
			_from = city.cam.global_transform
			_from_fov = city.cam.fov
			_park()
			_back_on_foot()
			_t = SIT
		DRIVE: state = STOPPING; _t = 0.0
		STOPPING: state = DRIVE


func view() -> void:
	eye.first = not eye.first


# ------------------------------------------------------------------ on foot

func _look_about(delta: float) -> void:
	_look_t += delta
	if _look_t < LOOK_S: return
	_look_t = 0.0
	var at := Vector2(hero.pos.x, hero.pos.z)
	if hero.state != hero.GROUND or hero.pos.y > 1.2 or walls.streets == null:
		near = {}
	else:
		_round_t += LOOK_S
		if _round_at.distance_to(at) > 5.0 or _round_t > 1.0:      # (and a month may have cleared a lot, or brought cars)
			_round_at = at
			_round_t = 0.0
			_round = walls.streets.cars_near(at, 14.0)
		near = _facing(at)
	if not near.is_empty():
		walls.want(at, 40.0)
		walls.work(FILE_US)
	_tell({} if near.is_empty() else {"ask": "Get in"})


# is it still where it was when the player was asked?
func _there(n: Dictionary) -> bool:
	if n.has("car"): return n["car"] in left
	for e in walls.streets.cars_near(n["at"], 0.5):
		if is_same(e[3], n["home"][3]): return true
	return false


# the nearest car the player is looking towards
func _facing(at: Vector2) -> Dictionary:
	var best := {}
	var least := INF
	var look := Vector2(-sin(city.yaw), -cos(city.yaw))
	var all := []
	for e in _round:
		var x: Transform3D = e[4]
		if walls.streets.taken_cars.has([e[0], e[1], e[2]] if e[2] >= 0 else walls.streets._car_key(e[3])): continue
		all.append({"at": Vector2(x.origin.x, x.origin.z), "yaw": atan2(x.basis.z.x, x.basis.z.z), "model": e[0], "paint": e[5], "home": e})
	for o in left: all.append({"at": o.body.middle(), "yaw": o.body.yaw, "model": o.model, "car": o})
	for n in all:
		var k: Dictionary = Kinds.of(n["model"])
		var d: Vector2 = at - n["at"]
		if d.length() > 12.0: continue
		var f := Vector2(-sin(n["yaw"]), -cos(n["yaw"]))
		var s := Vector2(-f.y, f.x)
		var on: Vector2 = n["at"] + f * clampf(d.dot(f), -k["long"] * 0.5, k["long"] * 0.5) + s * clampf(d.dot(s), -k["wide"] * 0.5, k["wide"] * 0.5)
		var far := at.distance_to(on)
		if far > REACH: continue
		var to := ((on.lerp(n["at"], 0.3)) - at).normalized()
		# at its side it need not be looked at, and the one just left not at all
		if look.dot(to) < ((-2.0 if n.has("car") else -0.4) if far < 1.0 else 0.35): continue
		var cost := far + (1.0 - look.dot(to)) * 1.5
		if cost < least: least = cost; best = n
	return best


# ------------------------------------------------------------------ getting in

func _take(n: Dictionary) -> void:
	_good = []
	_veiled = null
	if n.has("car"):
		car = n["car"]
		left.erase(car)
		if car.solid: car.solid.off = true
		car.solid = null
		hero.drop_circles(car.circles)
		car.circles = []
	else:
		# the parked one goes and the real one comes in the same frame, in the same place
		car = _make(n["model"], n["paint"])
		car.home = n["home"]
		car.mat.set_shader_parameter("own", fposmod(car.home[4].origin.x * 0.317 + car.home[4].origin.z * 0.731, 1.0))
		car.body.ground_at = Callable()
		car.body.place(Vector2.ZERO, n["yaw"])
		car.body.p = n["at"] + car.body.fwd() * car.body.weight_at
		car.body.ground_at = walls.height
		car.body.place(car.body.p, n["yaw"])
		walls.streets.take_car(car.home)
		hero.drop_circles_at(n["at"])
		for s in walls.near(n["at"], 1.0):
			if not s.car.is_empty() and is_same(s.car, car.home[3]): s.off = true
	near = {}
	car.settle = 0.0
	_draw(car, 1.0)
	_tell({})
	state = TO_DOOR
	_t = 0.0
	# the nearer door that can be got to, the driver's for choice
	var here := Vector2(hero.pos.x, hero.pos.z)
	walls.want(here, 60.0)
	var best := INF
	for side in [-1.0, 1.0]:
		var at := _door_at(car, side)
		var route := _route(here, at, car)
		var far := (1.2 if side > 0.0 else 0.0) + (40.0 if not _stands(at) else 0.0)
		var p := here
		for q in route: far += p.distance_to(q); p = q
		if far < best: best = far; _way = route; _door = at; _seat_side = side
	# the eye sets off behind the car at once, and is there as the person is in the seat
	var walk := 0.0
	for q in _way: walk += here.distance_to(q); here = q
	_begin_glide(clampf(walk / 4.2 + 0.5, GLIDE, 1.8))
	walls.driven = [car.body, _half()]
	_gather(true)
	eye.begin(car, true)


# where a person stands at a door: -1 the left one
func _door_at(c: Car, side: float) -> Vector2:
	var b = c.body
	return b.middle() + b.right() * side * (float(c.k["wide"]) * 0.5 + DOOR) - b.fwd() * (c.k["seat"] as Vector3).z


func _stands(q: Vector2, r := 0.3) -> bool:
	return walls.room(q, r)


# from a to b round the car
func _route(a: Vector2, b: Vector2, c: Car) -> Array:
	var f: Vector2 = c.body.fwd()
	var s: Vector2 = c.body.right()
	var m: Vector2 = c.body.middle()
	var hx: float = float(c.k["wide"]) * 0.5 + 0.35
	var hz: float = float(c.k["long"]) * 0.5 + 0.35
	var box := PackedVector2Array([m + f * hz - s * hx, m + f * hz + s * hx, m - f * hz + s * hx, m - f * hz - s * hx])
	var out := PackedVector2Array()
	for q in box: out.append(m + (q - m) * 1.0 + (q - m).normalized() * 0.15)
	if not _crosses(a, b, box): return [b]
	var best := [b]
	var least := INF
	for i in 4:
		for path in [[out[i]], [out[i], out[(i + 1) % 4]], [out[i], out[(i + 3) % 4]]]:
			var all: Array = path + [b]
			var p := a
			var far := 0.0
			var ok := true
			for q in all:
				if _crosses(p, q, box): ok = false; break
				far += p.distance_to(q); p = q
			if ok and far < least: least = far; best = all
	return best


static func _crosses(a: Vector2, b: Vector2, box: PackedVector2Array) -> bool:
	for i in 4:
		if Geometry2D.segment_intersects_segment(a, b, box[i], box[(i + 1) % 4]) != null: return true
	return false


func _walk_up(delta: float) -> void:
	if not walls.ready():
		walls.work(2000)
		_gather(true)
	var at := Vector2(hero.pos.x, hero.pos.z)
	var go := minf(hero.vel.length() + 22.0 * delta, 4.2) * delta
	while go > 0.0 and not _way.is_empty():
		var to: Vector2 = _way[0]
		var d := at.distance_to(to)
		if d <= go: at = to; go -= d; _way.pop_front()
		else: at += (to - at) / d * go; go = 0.0
	hero.led(delta, Vector3(at.x, 0.0, at.y), NAN, false)
	hero.show_body(smoothstep(0.4, 1.0, city.cam.global_position.distance_to(hero.at + Vector3(0, 1.5, 0))))
	_frame(delta)
	if _way.is_empty() or _t > 4.0:
		state = IN
		_t = 0.0
		_gather(true)
		for s in solids: walls._let_out(s)          # (some are parked half round a lamp post)


# from the door into the seat, down and out of sight, while the eye goes round behind
func _sit_down(delta: float) -> void:
	walls.work(4000 if _t > SIT else 2000)
	var u := clampf(_t / SIT, 0.0, 1.0)
	_lead(car, delta, u)
	_frame(delta)
	if u >= 1.0 and walls.ready():
		hero.veil = 0.0
		hero.visible = false
		state = DRIVE
		_t = 0.0


# the person `u` of the way from the door to the seat
func _lead(c: Car, delta: float, u: float) -> void:
	var seat: Vector3 = c.k["seat"]
	var b = c.body
	var in_ := Vector2(b.middle() - b.fwd() * seat.z - b.right() * absf(seat.x) * -_seat_side * 0.8)
	var e := smoothstep(0.0, 1.0, u)
	var at := _door.lerp(in_, e)
	hero.veil = 1.0 - smoothstep(0.45, 0.95, u)
	hero.led(delta, Vector3(at.x, -0.45 * e, at.y), b.yaw, false)


func _begin_glide(secs := GLIDE) -> void:
	_glide_s = secs
	_from = city.cam.global_transform
	_from_at = car.drawn.origin
	_from_fov = city.cam.fov
	_glide = 0.0
	_clamp = 1.0
	_clamp_to = 1.0


func _half() -> Vector2:
	return Vector2(float(car.k["long"]), float(car.k["wide"])) * 0.5


# the eye on its way from where it was to where it belongs now; what it left moves with the car
func _glide_on(delta: float) -> void:
	if _glide >= 1.0: return
	_glide = minf(1.0, _glide + delta / _glide_s)
	var from := _from.origin + (car.drawn.origin - _from_at if car != null else Vector3.ZERO)
	_glide_eye(from, car.drawn.origin + Vector3(0, float(car.k["high"]) + 0.25, 0), delta)


# `_glide` of the way from `from` to where the camera now belongs, over low cars and round walls: it gives way towards
# `safe`, which is in the open, a little before it gets to one.
func _glide_eye(from: Vector3, safe: Vector3, delta: float) -> void:
	var to: Transform3D = city.cam.global_transform
	var free := 1.0
	for ahead in [0.0, 0.1, 0.2, 0.3, 0.4, 0.5]:
		free = minf(free, walls.clear(safe, from.lerp(to.origin, smoothstep(0.0, 1.0, minf(1.0, _glide + ahead))), solids, 0.25, Walls.OVER))
	_clamp_to = lerpf(_clamp_to, free, 1.0 - exp(-(24.0 if free < _clamp_to else 8.0) * delta))      # (eased twice: it sets off gently)
	_clamp = lerpf(_clamp, _clamp_to, 1.0 - exp(-20.0 * delta))
	var u := smoothstep(0.0, 1.0, _glide)
	var at := from.lerp(to.origin, u)
	at = safe.lerp(at, lerpf(_clamp, 1.0, smoothstep(0.85, 1.0, _glide)))      # (where it is going is free already)
	if walls.inside(at, solids): at = safe.lerp(at, walls.clear(safe, at, solids, 0.25, 0.0))
	at.y += walls.lift(at, solids) * (1.0 - smoothstep(0.85, 1.0, _glide))
	city.cam.global_transform = Transform3D(to.basis, at)
	city.cam.fov = lerpf(_from_fov, city.cam.fov, u)


# ------------------------------------------------------------------ driving

# The keys, as the car's pedals and wheel: W is gas and S the brake, and S standing still is reverse. While the cursor is
# free (a card or the map is open, or another window) and no key is down, the car brakes and stands: it never drives itself.
func _hands() -> void:
	var b = car.body
	var go := 1.0 if held.has("gas") or city.walk_key(KEY_W, "KeyW") or city.walk_key(KEY_UP, "ArrowUp") else 0.0
	var stop := 1.0 if held.has("brake") or city.walk_key(KEY_S, "KeyS") or city.walk_key(KEY_DOWN, "ArrowDown") else 0.0
	var turn := 0.0
	if held.has("left") or city.walk_key(KEY_A, "KeyA") or city.walk_key(KEY_LEFT, "ArrowLeft"): turn += 1.0
	if held.has("right") or city.walk_key(KEY_D, "KeyD") or city.walk_key(KEY_RIGHT, "ArrowRight"): turn -= 1.0
	var hand: bool = held.has("hand") or city.walk_key(KEY_SPACE, "Space")
	var mine := state != STOPPING
	if state == STOPPING: go = 0.0; stop = 1.0; turn = 0.0
	elif city.walk_paged and not city.walk_hold and go + stop + absf(turn) == 0.0 and not hand:
		stop = 0.5
		mine = false
	drive_with(b, go, stop, turn, hand, mine)


# pedals to the body: which of the two is the gas depends on the way it goes
static func drive_with(b, go: float, stop: float, turn: float, hand: bool, may_reverse := true) -> void:
	if b.back:
		if go > 0.0 and b.forward > -0.6: b.back = false
		elif stop <= 0.0 and go <= 0.0 and absf(b.forward) < 0.3: b.back = false
	elif may_reverse and stop > 0.0 and go <= 0.0 and b.forward < 0.5 and b.speed() < 1.5: b.back = true
	if b.back:
		b.gas = stop if may_reverse else 0.0
		b.brake = go if may_reverse else 1.0
	else:
		b.gas = 0.0 if stop > 0.0 else go
		b.brake = stop
		if go <= 0.0 and stop <= 0.0 and b.speed() < 0.4: b.brake = 0.3      # (it stands where it stops)
	b.steer = turn
	b.hand = hand


func _drive(delta: float) -> void:
	walls.want(car.body.p, 60.0 + car.body.speed() * 2.0)
	walls.work(FILE_US if car.body.speed() < 25.0 else FILE_US * 2)
	_hands()
	_advance(delta)
	_frame(delta)
	hero.carry(car.drawn.origin)
	_tell({"on": true, "mph": int(roundf(car.body.speed() * 2.23694))})
	if state == STOPPING and (car.body.speed() < 0.25 or _t > 9.0): _get_out()


# the fixed steps that have come due
func _advance(delta: float) -> void:
	acc += minf(delta, 0.1)
	while acc >= Body.STEP:
		acc -= Body.STEP
		if script_.is_valid(): script_.call(car.body, _steps)
		one_step()


func one_step() -> void:
	_steps += 1
	var b = car.body
	b.step()
	_gather()
	var hit: float = walls.meet(b, solids, _half(), float(car.k["high"]))
	if hit > 0.8:
		knocks += 1
		hardest = maxf(hardest, hit)
	_age += 1
	if _steps % 24 == 0: _guard()


# what stands round the car, looked up again as it goes
func _gather(now := false) -> void:
	var b = car.body
	if not now and _age < 60 and _at.distance_to(b.p) < 3.0: return
	_at = b.p
	_age = 0
	solids = walls.near(b.middle(), float(car.k["long"]) * 0.5 + maxf(9.0, eye._back + 2.0), 0.25, 6.0)
	walls.rings_of(solids)


# The last of it: should a car ever be in a wall or off the land all the same, it goes back to where it last stood free.
func _guard() -> void:
	var b = car.body
	var m: Vector2 = b.middle()
	var bad: bool = not (is_finite(b.p.x) and is_finite(b.p.y) and is_finite(b.yaw)) or not walls.land(m)
	if not bad:
		for o in solids:
			if o.kind == Walls.RING and o.lo < 1.0 and o.hi > 1.0 and o.box.has_point(m) and Geometry2D.is_point_in_polygon(m, o.pts): bad = true
	if not bad: _good = [b.p, b.yaw]; return
	rescued += 1
	if not is_finite(b.p.x + b.p.y + b.yaw): b.place(Vector2(hero.pos.x, hero.pos.z), 0.0)
	# (a building that went up round it is there to stay: then the road)
	var back := false
	if not _good.is_empty():
		var f := Vector2(-sin(_good[1]), -cos(_good[1]))
		back = _fits(_good[0] - f * b.weight_at, f, Vector2.ZERO)
	if back: b.place(_good[0], _good[1])
	else: _to_road()

var rescued := 0


func _frame(delta: float) -> void:
	_draw(car, acc / Body.STEP)
	if car.blanket > 0.0 and car.body.speed() > 1.0: car.blanket = maxf(0.0, car.blanket - delta * 0.4)
	eye.place(car, solids, delta)
	_glide_on(delta)
	_show(car, eye.shown)
	_seat_view(car, eye._first > 0.8 and _glide >= 0.9)


# would it stand free of everything with its middle at `at`, its nose along f?
func _fits(at: Vector2, f: Vector2, room: Vector2) -> bool:
	var half := _half() + room
	for o in walls.near(at, half.length()):
		if not walls._touch(o, at, f, Vector2(-f.y, f.x), half).is_empty(): return false
	return true


# the car set back on the road, where a lane is free, facing the way it goes. The view is there with it.
func reset() -> void:
	if state == DRIVE: _to_road()


func _to_road() -> void:
	var b = car.body
	var flow = city.life.flow if city.get("life") != null else null
	if flow == null or not flow.has_method("lanes_near"): return
	var tried := 0
	var looked := 0.0
	for reach in [80.0, 250.0, 600.0]:
		for spot in flow.lanes_near(Vector2(b.p.x, -b.p.y), reach):
			var at := Vector2(spot[0].x, -spot[0].y)
			if at.distance_to(b.p) <= looked: continue
			tried += 1
			if tried > 80: return
			walls.want(at, 12.0)
			walls.work(0)
			var heading := atan2(-spot[1].x, spot[1].y)
			var f := Vector2(-sin(heading), -cos(heading))
			if not _fits(at, f, Vector2(0.6, 0.25)): continue
			b.place(at + f * b.weight_at, heading)
			_good = [b.p, b.yaw]
			_draw(car, 1.0)
			_gather(true)
			city.yaw = heading
			city.walk_pitch = Eye.LEVEL
			_glide = 1.0
			eye.begin(car)
			eye.place(car, solids, 0.0, true)
			return
		looked = reach


# ------------------------------------------------------------------ getting out

func _get_out() -> void:
	var b = car.body
	b.v = Vector2.ZERO; b.w = 0.0
	var at := way_out()
	_door = at
	hero.veil = 0.0
	hero.visible = true
	_from = city.cam.global_transform
	_from_at = car.drawn.origin
	_from_fov = city.cam.fov
	_park()
	hero.pos = Vector3(at.x, 0.0, at.y)
	_back_on_foot()
	_t = 0.0
	_lead(left[-1], 0.0, 1.0)
	hero.let_go = true                      # (the handbrake still held is no jump)


# the eye begins its way back to the walker's shoulder
func _back_on_foot() -> void:
	state = OUT
	_glide = 0.0
	_clamp = 1.0
	_clamp_to = 1.0
	_veiled = left[-1]
	hero.eye.reset()
	_tell({})


# Somewhere beside the car that is free ground: a door, a corner, an end; else the nearest free place round about. Never
# through a wall.
func way_out() -> Vector2:
	var b = car.body
	var m: Vector2 = b.middle()
	var f: Vector2 = b.fwd()
	var s: Vector2 = b.right()
	var hx: float = float(car.k["wide"]) * 0.5 + DOOR
	var hz: float = float(car.k["long"]) * 0.5 + DOOR
	var z: float = -(car.k["seat"] as Vector3).z
	var mine = _solid_of(car)
	for side in [-1.0, 1.0]:
		for along in [z, z - 1.0, z + 1.0, -hz * 0.8, hz * 0.8]:
			var q: Vector2 = m + s * side * hx + f * along
			if _may_stand(q, m, mine): _seat_side = side; return q
	for q in [m - f * hz, m + f * hz]:
		if _may_stand(q, m, mine): return q
	for ring in 24:
		for i in 12 + ring * 2:
			var a := TAU * i / (12 + ring * 2)
			var q := m + Vector2(cos(a), sin(a)) * (hz + 0.3 + ring * 0.8)
			if _may_stand(q, m, mine): return q
	var last: Vector3 = hero._clear_spot(Vector3(m.x, 0.0, m.y))
	return Vector2(last.x, last.z)


func _may_stand(q: Vector2, from: Vector2, mine) -> bool:
	return walls.room(q, 0.36, mine) and walls.open(from, q, mine) and not _in_box(q, car, 0.34) \
		and not hero._in_vehicle(Vector3(q.x, 0.5, q.y))


static func _in_box(q: Vector2, c: Car, room: float) -> bool:
	var d: Vector2 = q - c.body.middle()
	return absf(d.dot(c.body.fwd())) < float(c.k["long"]) * 0.5 + room and absf(d.dot(c.body.right())) < float(c.k["wide"]) * 0.5 + room


func _climb_out(delta: float) -> void:
	_rock(delta)
	var u := clampf(1.0 - _t / SIT, 0.0, 1.0)
	if u > 0.0:
		_lead(left[-1], delta, u)
		hero._place_camera(delta, _glide == 0.0)
	else:
		hero.veil = 1.0
		hero.step(delta)
	_glide_back(delta)
	_unveil()
	if _glide >= 1.0 and u <= 0.0: _on_foot()


func _glide_back(delta: float) -> void:
	_glide = minf(1.0, _glide + delta / GLIDE)
	_glide_eye(_from.origin, hero.at + Vector3(0, 1.5, 0), delta)


# the car just left shows itself whole again once the eye is clear of it
func _unveil() -> void:
	if _veiled == null: return
	var part := eye_shown(_veiled, city.cam.global_position)
	_show(_veiled, part)
	if part >= 1.0 and state == FOOT: _veiled = null


# a left car hides nothing but an eye inside it
func eye_shown(c: Car, at: Vector3) -> float:
	var d := c.drawn.affine_inverse() * at
	var out := Vector3(maxf(absf(d.x) - float(c.k["wide"]) * 0.5, 0.0), maxf(d.y - float(c.k["high"]), 0.0), maxf(absf(d.z) - float(c.k["long"]) * 0.5, 0.0)).length()
	return smoothstep(0.03, 0.22, out)


# the car stays where it is, with the handbrake on
func _park() -> void:
	var b = car.body
	b.gas = 0.0; b.brake = 1.0; b.steer = 0.0; b.hand = true; b.back = false
	car.settle = 1.5
	car.acc = 0.0
	walls.driven = null
	_show(car, 1.0)
	_seat_view(car, false)
	left.append(car)
	_stand_in_way(car)
	car = null
	if left.size() > MOST_LEFT: _send_home()


# for whoever walks or drives after: it is in the way as any parked car is
func _stand_in_way(c: Car) -> void:
	c.solid = _solid_of(c)
	walls._add(c.solid)
	if c.circles.is_empty() and hero != null and hero.active:
		c.circles = hero.car_circles(c.body.middle(), c.body.fwd(), float(c.k["long"]) * 0.5, float(c.k["wide"]) * 0.5, c.drawn.origin.y, float(c.k["high"]))


func _solid_of(c: Car):
	if c.solid: return c.solid
	var s := Walls.Solid.new()
	s.kind = Walls.BOX
	s.lo = c.drawn.origin.y
	s.hi = s.lo + float(c.k["high"])
	Walls.turn_box(s, c.body.middle(), c.body.right(), float(c.k["wide"]) * 0.5, float(c.k["long"]) * 0.5)
	return s


# the one furthest off goes back to where it was parked, if that is out of sight and nothing else stands there now
func _send_home() -> void:
	var at := Vector2(hero.pos.x, hero.pos.z)
	var far := 150.0
	var who: Car = null
	for c in left:
		if c.home.is_empty() or c.body.p.distance_to(at) <= far: continue
		var h: Vector3 = c.home[4].origin
		var there := Vector2(h.x, h.z)
		if there.distance_to(at) < 150.0 or left.any(func(o): return o.body.p.distance_to(there) < 9.0): continue
		far = c.body.p.distance_to(at); who = c
	if who == null: return
	left.erase(who)
	if who.solid: who.solid.off = true
	hero.drop_circles(who.circles)
	walls.streets.take_car(who.home, true)
	# and it is in the way there again
	var t: Transform3D = who.home[4]
	var place := Vector2(t.origin.x, t.origin.z)
	var found := false
	for k in walls.grid.get(Vector2i((place / Walls.CELL).floor()), []):
		if not k.car.is_empty() and is_same(k.car, who.home[3]): k.off = false; found = true
	if not found: walls._stand(who.model, t)[0].car = who.home[3]
	if who.home[2] >= 0: hero.car_circles(place, Vector2(t.basis.z.x, t.basis.z.z).normalized(), 2.45, 0.93, t.origin.y, float(who.k["high"]))
	who.node.queue_free()


# a car just left still rocks a little on its springs
func _rock(delta: float) -> void:
	for c in left:
		if c.settle <= 0.0: continue
		c.settle -= delta
		c.acc += minf(delta, 0.1)
		while c.acc >= Body.STEP: c.acc -= Body.STEP; c.body.step()
		if c.settle <= 0.0: c.body.v = Vector2.ZERO; c.body.w = 0.0; c.body.settle()
		_draw(c, c.acc / Body.STEP)


# ------------------------------------------------------------------ drawing

func _make(model: String, paint: Color) -> Car:
	var c := Car.new()
	c.model = model
	c.paint = paint
	c.k = Kinds.of(model)
	c.body = Body.new()
	c.body.setup(c.k)
	c.node = Node3D.new()
	add_child(c.node)
	c.mat = ShaderMaterial.new()
	c.mat.shader = preload("res://life_drive.gdshader")
	c.mat.set_shader_parameter("paint", Vector3(paint.r, paint.g, paint.b))
	c.mat.set_shader_parameter("axles", Vector2(-float(c.k["axle"]), float(c.k["wheelbase"]) - float(c.k["axle"])))
	var t: Array = TYRES[model]
	c.mat.set_shader_parameter("tyre", Vector3(c.k["wheel"], t[0], t[1]))
	var mesh: Mesh = LM.mesh(model)
	var body := MeshInstance3D.new()
	body.mesh = mesh
	body.material_override = c.mat
	body.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	body.extra_cull_margin = 1.0
	# its shadow stays when the car itself is out of the picture's way
	var shade := MeshInstance3D.new()
	shade.mesh = mesh
	shade.material_override = StandardMaterial3D.new()
	shade.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY
	if _square == null:
		_square = PlaneMesh.new()
		_square.size = Vector2.ONE
	var under := MeshInstance3D.new()
	under.mesh = _square
	under.custom_aabb = AABB(Vector3(-2, -0.2, -7), Vector3(4, 0.4, 14))
	under.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var dark := ShaderMaterial.new()
	dark.shader = preload("res://life_drive_under.gdshader")
	dark.set_shader_parameter("under_m", Vector2(float(c.k["wide"]) - 0.1, c.k["long"]))
	under.material_override = dark
	for n in [body, shade, under]:
		n.layers = Layers.SMALL
		n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		c.node.add_child(n)
	_make_cabin(c)
	return c


# (long enough to have been in several pictures: with the clock stopped there are only 12 a second)
var _warm_t := 0.0
func _cool(delta: float) -> void:
	_warm_t += delta
	if _warm_t < 1.5: return
	_warm.node.queue_free()
	_warm = null


func _draw(c: Car, part: float) -> void:
	var b = c.body
	var at: Array = b.pose(part)
	c.drawn = at[0]
	c.node.transform = at[0]
	if c.cabin.visible: (c.cabin.get_child(2) as Node3D).transform.basis = _tilt(c.model) * Basis(Vector3.BACK, clampf(b.wheel_angle * 13.0, -7.0, 7.0))
	# the dark patch lies on the street, not on the leaning body
	var flat := Basis(Vector3.UP, atan2(c.drawn.basis.z.x, c.drawn.basis.z.z))
	var low := Vector3(c.drawn.origin.x, (b.ground[0] + b.ground[1] + b.ground[2] + b.ground[3]) * 0.25, c.drawn.origin.z)
	(c.node.get_child(2) as Node3D).transform = c.drawn.affine_inverse() * Transform3D(flat, low)
	c.mat.set_shader_parameter("lift", at[1])
	c.mat.set_shader_parameter("turned", at[2])
	var t := tan(float(at[3]))
	var wb: float = c.k["wheelbase"]
	var half: float = float(c.k["track"]) * 0.5
	c.mat.set_shader_parameter("steer", Vector2(atan(t * wb / (wb - t * half)), atan(t * wb / (wb + t * half))))
	var lit: bool = c == car and (b.brake > 0.05 and not b.back or b.back and b.brake > 0.05)
	if lit != c.lit:
		c.lit = lit
		c.mat.set_shader_parameter("braking", 1.0 if lit else 0.0)
	c.mat.set_shader_parameter("blanket", c.blanket if not c.home.is_empty() else 0.0)


# how the steering wheel stands: a bus's lies flatter
static func _tilt(model: String) -> Basis:
	return Basis(Vector3.RIGHT, deg_to_rad(-58.0 if model in ["car_truck", "car_bus"] else -24.0))


# What the driver has round him: the shell of the car from the inside, a dashboard and a wheel. Hidden but from the seat.
static var _dashes := {}
func _make_cabin(c: Car) -> void:
	var k := c.k
	var seat: Vector3 = k["seat"]
	var cowl: Vector2 = k["cowl"]
	var inside := MeshInstance3D.new()
	inside.mesh = LM.mesh(c.model)
	var skin := ShaderMaterial.new()
	skin.shader = preload("res://life_drive_in.gdshader")
	skin.set_shader_parameter("seat", seat.y)
	skin.set_shader_parameter("belt", cowl.x + 0.04)
	inside.material_override = skin
	if not _dashes.has(c.model): _dashes[c.model] = _dash(float(k["wide"]) * 0.5 - 0.07, cowl, seat, k["brow"])
	var dash := MeshInstance3D.new()
	dash.mesh = _dashes[c.model]
	var dark := StandardMaterial3D.new()
	dark.albedo_color = Color(0.17, 0.175, 0.185)
	dark.roughness = 0.85
	dash.material_override = dark
	var wheel := MeshInstance3D.new()
	if not _dashes.has("wheel"): _dashes["wheel"] = _rim()
	wheel.mesh = _dashes["wheel"]
	wheel.material_override = dark
	wheel.transform = Transform3D(_tilt(c.model), Vector3(seat.x, cowl.x - 0.1, minf(seat.z - 0.42, cowl.y + 0.62)))
	c.cabin = Node3D.new()
	c.cabin.visible = false
	c.node.add_child(c.cabin)
	for n in [inside, dash, wheel]:
		n.layers = Layers.SMALL
		n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		c.cabin.add_child(n)


# the dashboard: one rounded shape from the foot of the windscreen back, with a hood over the gauges; and the frame of the windscreen
static func _dash(half: float, cowl: Vector2, seat: Vector3, brow: Vector3) -> Mesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var shape := [Vector2(-0.25, -0.02), Vector2(0.24, 0.0), Vector2(0.34, -0.015), Vector2(0.39, -0.05), Vector2(0.4, -0.1), Vector2(0.36, -0.2), Vector2(0.34, -0.7)]
	var cols := 48
	for i in cols + 1:
		var x := lerpf(-half, half, float(i) / cols)
		var d := (x - seat.x) / 0.21
		var hump := 0.065 * pow(maxf(0.0, 1.0 - d * d), 0.6)
		for j in shape.size():
			var up: float = hump * smoothstep(-0.25, 0.25, shape[j].x) if j < 4 else 0.0
			st.add_vertex(Vector3(x, cowl.x + shape[j].y + up, cowl.y + shape[j].x))
	var n := shape.size()
	for i in cols:
		for j in n - 1:
			var a := i * n + j
			for v in [a, a + n, a + 1, a + 1, a + n, a + n + 1]: st.add_index(v)
	st.generate_normals()
	var mesh := st.commit()
	st = SurfaceTool.new()
	var foot := Vector3(half - 0.04, cowl.x - 0.03, cowl.y + 0.16)
	for bar in [[foot, brow], [foot * Vector3(-1, 1, 1), brow * Vector3(-1, 1, 1)], [brow, brow * Vector3(-1, 1, 1)]]:
		var rod := CapsuleMesh.new()
		rod.radius = 0.03
		rod.height = (bar[1] - bar[0]).length() + 0.06
		rod.radial_segments = 12; rod.rings = 4
		st.append_from(rod, 0, Transform3D(Basis.looking_at(bar[1] - bar[0]) * Basis(Vector3.RIGHT, PI / 2), (bar[0] + bar[1]) * 0.5))
	return st.commit(mesh)


# the steering wheel: a rim, two spokes and a hub, facing +z
static func _rim() -> Mesh:
	var st := SurfaceTool.new()
	var ring := TorusMesh.new()
	ring.inner_radius = 0.168; ring.outer_radius = 0.198; ring.rings = 40; ring.ring_segments = 10
	st.append_from(ring, 0, Transform3D(Basis(Vector3.RIGHT, PI / 2), Vector3.ZERO))
	var hub := SphereMesh.new()
	hub.radius = 0.06; hub.height = 0.05; hub.radial_segments = 20; hub.rings = 8
	st.append_from(hub, 0, Transform3D(Basis(Vector3.RIGHT, PI / 2), Vector3(0, 0, -0.01)))
	var bar := BoxMesh.new()
	bar.size = Vector3(0.35, 0.03, 0.014)
	st.append_from(bar, 0, Transform3D(Basis(), Vector3(0, 0, -0.008)))
	bar = BoxMesh.new()
	bar.size = Vector3(0.03, 0.17, 0.014)
	st.append_from(bar, 0, Transform3D(Basis(), Vector3(0, -0.09, -0.008)))
	return st.commit()


# seen from the seat, or from outside
func _seat_view(c: Car, on: bool) -> void:
	if c.cabin.visible == on: return
	c.cabin.visible = on
	c.mat.set_shader_parameter("seat", (c.k["seat"] as Vector3).y if on else 0.0)


func _show(c: Car, share: float) -> void:
	c.mat.set_shader_parameter("shown", share)
	(c.node.get_child(0) as Node3D).visible = share > 0.01


# ------------------------------------------------------------------ the page

# {ask}: the line to press the key for; {on, mph}: in a car. Only as it changes.
func _tell(what: Dictionary) -> void:
	if what == said: return
	said = what
	if city.has_method("_ride_say"): city._ride_say(what)

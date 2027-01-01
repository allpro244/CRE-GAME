# DRIVING: walk up to a car in street view, get in, drive anywhere the streets go, and get out again. (DRIVING.md)
#
# city.gd makes one of these when street view begins and hands it every frame (step). On foot it only looks which car the
# player is facing. Taken, a car leaves the list it was drawn from in the same frame that it becomes a real one: a body
# of its own (car_body.gd) at a fixed step, the walls and kerbs round it (car_walls.gd), a camera (drive_camera.gd), and a mesh with
# wheels that turn. It stays where it is left. One in the traffic is waved down first, and its driver gets out.
# The traffic and the people are told where the car is, and keep clear of it (flow_live.gd, people.gd).
# A look only: nothing here reaches the simulation.
extends Node3D

const Body := preload("res://car_body.gd")
const Kinds := preload("res://car_kinds.gd")
const Walls := preload("res://car_walls.gd")
const Eye := preload("res://drive_camera.gd")
const LM := preload("res://life_meshes.gd")
const Layers := preload("res://layers.gd")

enum { FOOT, TO_DOOR, IN, DRIVE, STOPPING, OUT, HAIL }

const REACH := 2.6               # metres from a car's side that it can be got into
const WAVE := 5.0                # and from where one in the traffic stops, if its driver brakes now
const HAIL_S := 6.0              # seconds it has to stop in
const DOOR := 0.5                # from its side to where a person stands at the door
const SIT := 0.5                 # seconds from the door to the seat, and back
const GLIDE := 0.9               # seconds the eye takes from over the shoulder to behind the car
const WHIRL := 5.0               # radians a second the view turns at most on the way
const LOOK_S := 0.1              # how often the nearest car is looked for, on foot
const FILE_US := 500             # microseconds a frame for filing what stands on the streets ahead
const MOST_LEFT := 40            # cars left about the town; past that the furthest goes back to where it was parked
# the inner and outer side of each model's wheels, metres from its middle
const TYRES := {"car_sedan": [0.665, 0.935], "car_suv": [0.69, 0.975], "car_taxi": [0.725, 0.995], "car_van": [0.745, 1.02],
	"car_truck": [0.62, 1.2], "car_mixer": [0.62, 1.225], "car_bus": [0.94, 1.295], "car_hatch": [0.625, 0.895]}


class Car:
	var model := "car_sedan"
	var paint := Color.WHITE
	var k := {}
	var body                            # car_body.gd
	var home := []                      # the place it was parked at (streets.gd cars_near)
	var flow := -1                      # or which of the traffic's it was (flow.gd)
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
var _view := 0.0                 # which way it looks on that way, how far that is from where it belongs, and how fast it turns
var _view_off := NAN
var _view_v := 0.0
var _by_way := true
var _good := []                      # the last place it stood free of everything
var _veiled: Car = null              # the car just left, while the eye may still be in it
var _clamp_to := 1.0
var _clamp := 1.0                    # how much of its way from the person or the car a gliding eye may go
var _warm: Car = null
var _square: PlaneMesh
var _steps := 0
var _hailed := -1                    # the car waved down
var _driver := -1                    # and the one who got out of it (people.gd)
var _boxes: Array = []               # the traffic near the car, as solids, and as what slides
var _sleds: Array = []
var _me                              # what the traffic sees of the player: flow_live.gd Thing
var _others: Array = []              # and of the cars left about
var _by_him: Array = []              # (of those, the near ones)
var _others_t := 0.0
var _stood := 0.0
var _heading := Vector2.ZERO         # which way the crowd's circle lies
var _walked_from := Vector2.INF      # where he last got out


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
		hero.let_go = true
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
	_sleds = []; _boxes = []
	var fl = _flow()
	if fl:
		if _hailed >= 0: fl.live.hail(_hailed, false)
		city.life.people.dangers = []
		city.life.people.blocks = []
		city.life.people.wide = false
		# the traffic still goes round what was left on the road
		_left_to_the_map()
	_hailed = -1


# with nobody in street view: only the cars left about are in the traffic's way
func _left_to_the_map() -> void:
	_others_t = 0.0
	_traffic(0.0)
	_me = null; _walker = null
	_flow().live.things = _others


# The same town is about to be built again (shell.gd _apply_city: a lot was split). Whoever drives stands beside the car
# until it is there; then every car left about it leaves its parking place once more.
func town_goes() -> void:
	leave()
	for o in left: o.settle = 0.0
	walls.streets = null; walls.world = null
	_others = []; _by_him = []


func town_stands() -> void:
	var streets = city.world.streets if city.world else null
	for o in left:
		if o.home.is_empty() or streets == null: continue
		var was: Vector3 = o.home[4].origin
		o.home = []
		for e in streets.cars_near(Vector2(was.x, was.z), 0.5):
			# (by the curb of whatever kind: the other City look, or other neighbors, may have put another one there: streets.gd _photo_cars)
			if e[2] >= 0 or e[0] == o.model: o.home = e; streets.take_car(e); break
	# (the traffic is laid out anew, the same as before: these are still out of it)
	var fl = _flow()
	if fl:
		for o in left:
			if o.flow < 0: continue
			if fl.total == 0: fl.live.taken[o.flow] = true
			elif o.flow < fl.total: fl.live.take(o.flow)
	if city.walking: begin(city)
	elif fl:
		walls.begin(city)
		_left_to_the_map()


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
		HAIL:
			used = false
			_rock(delta)
			_wait_for()
		TO_DOOR: _walk_up(delta)
		IN: _sit_down(delta)
		DRIVE, STOPPING: _drive(delta)
		OUT: _climb_out(delta)
	_traffic(delta)
	step_us = Time.get_ticks_usec() - t0
	return used


# the key, and the line on the screen: in or out
func use() -> void:
	match state:
		FOOT:
			if near.is_empty() or hero.state != hero.GROUND or not _there(near): return
			if near.has("flow"): _hail(near["flow"])
			else: _take(near)
		HAIL: _let_go()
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


# is the one key for getting in and out his now? (a controller has the same button for a building's door)
func wanted() -> bool:
	return state != FOOT or not near.is_empty()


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
	_tell({} if near.is_empty() else {"ask": "Take car" if near.has("flow") else "Get in"})


# is it still where it was when the player was asked?
func _there(n: Dictionary) -> bool:
	if n.has("car"): return n["car"] in left
	if n.has("flow"): return _flow() != null and _flow().car_state[n["flow"]] > 0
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
	var fl = _flow()
	if fl:
		for e in fl.live.cars_by(at, 30.0): all.append({"at": e[1], "yaw": e[2], "model": e[4], "flow": e[0], "v": e[3]})
	for n in all:
		var k: Dictionary = Kinds.of(n["model"])
		var f := Vector2(-sin(n["yaw"]), -cos(n["yaw"]))
		# (one that drives: where it would come to stand, if it sees him now)
		var v: float = n.get("v", 0.0)
		var d: Vector2 = at - (n["at"] + f * (v * 0.15 + v * v / 12.0))
		if d.length() > 12.0: continue
		var s := Vector2(-f.y, f.x)
		var on: Vector2 = n["at"] + f * clampf(d.dot(f), -k["long"] * 0.5, k["long"] * 0.5) + s * clampf(d.dot(s), -k["wide"] * 0.5, k["wide"] * 0.5)
		var far: float = at.distance_to(on + at - d - n["at"])
		if far > (WAVE if n.has("flow") else REACH): continue
		var to := ((on.lerp(n["at"], 0.3)) - at).normalized()
		# at its side it need not be looked at, and the one just left not at all
		if look.dot(to) < ((-2.0 if n.has("car") else -0.4) if far < 1.0 else 0.35): continue
		var cost := far + (1.0 - look.dot(to)) * 1.5
		if n.has("flow") and n["flow"] == near.get("flow", -1): cost -= 1.0      # (the one just asked about, for choice)
		if cost < least: least = cost; best = n
	return best


# ------------------------------------------------------------------ one in the traffic

func _flow():
	var life = city.get("life")
	if life == null or not is_instance_valid(life): return null
	var fl = life.get("flow")
	return fl if fl != null and "live" in fl else null


# its driver sees him and brakes
func _hail(c: int) -> void:
	if not _flow().live.hail(c): return
	_hailed = c
	_hailed_from = Vector2(hero.pos.x, hero.pos.z)
	near = {}
	_tell({})
	state = HAIL
	_t = 0.0


func _wait_for() -> void:
	var fl = _flow()
	if fl == null or not fl.live.on.has(_hailed) or not fl.live.on[_hailed].halt: _hailed = -1; _on_foot(); return
	var o = fl.live.on[_hailed].thing
	var at := Vector2(o.p.x, -o.p.y)
	walls.want(at, 30.0)
	walls.work(FILE_US)
	var here := Vector2(hero.pos.x, hero.pos.z)
	# (who walks off, and not to the car, no longer wants it)
	var near_it: float = here.distance_to(at) - o.hl
	if _t > HAIL_S or near_it > 20.0 or (here.distance_to(_hailed_from) > 3.0 and near_it > 3.0 and here.distance_to(at) > _hailed_from.distance_to(at) - 1.0): _let_go()
	elif fl.live.stopped(_hailed) and hero.state == hero.GROUND and hero.pos.y < 1.2 and _can_walk(here, at, o):
		var c := _hailed
		_hailed = -1
		_take({"at": at, "yaw": atan2(-o.f.x, o.f.y), "model": fl.MODELS[fl._kind(c)], "paint": fl.car_paint[c], "flow": c})


# nothing big between him and the car, either end of it or its middle?
func _can_walk(here: Vector2, at: Vector2, o) -> bool:
	var f := Vector2(o.f.x, -o.f.y)
	for end: float in [0.0, 1.0, -1.0]:
		if walls.open(here, at + f * o.hl * end): return true
	return false


# the player thinks better of it, or it could not stop: it drives on
func _let_go() -> void:
	var fl = _flow()
	if fl and _hailed >= 0: fl.live.hail(_hailed, false)
	_hailed = -1
	_on_foot()


# The driver gets out by his own door, or by the other if the player stands at it, and walks off.
func _turn_out(c: Car) -> void:
	var here := Vector2(hero.pos.x, hero.pos.z)
	var b = c.body
	var side := -1.0 if here.distance_to(_door_at(c, -1.0)) > 1.3 else 1.0
	var door := _door_at(c, side)
	var seat: Vector3 = c.k["seat"]
	var sits: Vector2 = b.middle() - b.fwd() * seat.z + b.right() * absf(seat.x) * side
	_driver = city.life.people.get_out(Vector2(sits.x, -sits.y), Vector2(door.x, -door.y), Vector2(b.fwd().x, -b.fwd().y))


# is the driver still in the player's way, who is about to step to `to`?
func _in_his_way(to: Vector2) -> bool:
	if _driver < 0: return false
	var q: Vector2 = city.life.people.p_at[_driver]
	if not _driver in city.life.people.extras or _t > 3.0: _driver = -1; return false
	return to.distance_to(Vector2(q.x, -q.y)) < 0.95


# What the traffic and the people have to keep clear of: the player, in a car or on foot on the road, and the cars left about.
func _traffic(delta: float) -> void:
	var fl = _flow()
	if fl == null: return
	var li = fl.live
	var crowd = city.life.people
	_others_t -= delta
	if _others_t <= 0.0:
		_others_t = 1.0
		li.walls = walls; li.people = crowd; crowd.walls = walls
		_others = []
		for o in left:
			var q = _thing_of(o, null)
			q.stands = true
			_others.append(q)
		var here := Vector2(hero.pos.x, -hero.pos.z)
		_by_him = _others.filter(func(q): return q.p.distance_to(here) < 120.0)
	var all := _others
	var on_wheels := car != null and state != OUT
	if on_wheels:
		_me = _thing_of(car, _me)
		_me.stands = _stood > 3.0
		_stood = _stood + delta if _me.fast < 0.3 else 0.0
		all = _others + [_me]
		if state in [TO_DOOR, IN] and hero.visible:
			if _walker == null: _walker = li.Thing.new(); _walker.off_clock = true
			_walker.p = Vector2(hero.pos.x, -hero.pos.z)
			_walker.v = Vector2(hero.vel.x, -hero.vel.z)
			_walker.fast = _walker.v.length()
			_walker.t = li.CLOCK.now()
			all.append(_walker)
	elif hero.active and hero.state == hero.GROUND and hero.pos.y < 0.1 and (li.busy() or state != FOOT or _on_road()):
		if _me == null or _me.c != -1: _me = li.Thing.new(); _me.off_clock = true
		_me.p = Vector2(hero.pos.x, -hero.pos.z)
		_me.v = Vector2(hero.vel.x, -hero.vel.z)
		_me.fast = _me.v.length()
		_me.t = li.CLOCK.now()
		all = _others + [_me]
	elif _me != null and _me.c == -2: _me = null
	li.things = all
	if not li.on.is_empty() and not on_wheels:
		walls.want(Vector2(hero.pos.x, hero.pos.z), 50.0)
		walls.work(FILE_US)
	# the people: this car, and those it has sent sliding
	var bad := []
	if on_wheels: bad.append(_me)
	for c in li.sleds:
		if li.on.has(c) and li.on[c].sled != null and li.on[c].thing.fast > 0.3: bad.append(li.on[c].thing)
	crowd.dangers = bad
	crowd.blocks = _by_him + ([_me] if on_wheels else [])
	for c in li.sleds:
		if li.on.has(c) and li.on[c].sled != null: crowd.blocks.append(li.on[c].thing)
	if driving() or state == TO_DOOR:
		var f: Vector2 = _me.v if _me.fast > 2.0 else _me.f * 2.0
		_heading = f.normalized() if _heading == Vector2.ZERO else _heading.lerp(f.normalized(), 1.0 - exp(-1.5 * delta))
		crowd.wide = true
		crowd.ahead = Vector3(_me.p.x + _heading.x * crowd.WIDE_ON, 0.0, -_me.p.y - _heading.y * crowd.WIDE_ON)
		_walked_from = Vector2(_me.p.x, -_me.p.y)
	elif crowd.wide and (not hero.active or _walked_from.distance_to(Vector2(hero.pos.x, hero.pos.z)) > 40.0):
		crowd.wide = false
		_heading = Vector2.ZERO


func _thing_of(c: Car, was):
	var o = was
	if o == null or o.c != -2: o = _flow().live.Thing.new()
	var b = c.body
	var m: Vector2 = b.middle()
	var f: Vector2 = b.fwd()
	o.c = -2 if c == car else -1
	o.off_clock = true
	o.p = Vector2(m.x, -m.y); o.f = Vector2(f.x, -f.y)
	o.hl = float(c.k["long"]) * 0.5; o.hw = float(c.k["wide"]) * 0.5
	o.v = Vector2(b.v.x, -b.v.y); o.w = b.w
	o.fast = b.speed()
	o.t = _flow().live.CLOCK.now()
	return o


# does he stand on the roadway? (asked ten times a second, when he is not up on a kerb)
func _on_road() -> bool:
	if _look_t == 0.0: _road = walls.streets != null and walls.height(hero.pos.x, hero.pos.z) < 0.1
	return _road

var _road := false
var _walker = null                     # him, on his way to the door of the one he stopped
var _hailed_from := Vector2.ZERO


# ------------------------------------------------------------------ getting in

func _take(n: Dictionary) -> void:
	_good = []
	_driver = -1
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
		car.home = n.get("home", [])
		car.flow = n.get("flow", -1)
		# (its own among all of them, as it was where it stood or drove: streets.gd, life_place.gdshaderinc)
		var own: float = 0.618034 * car.flow if car.flow >= 0 else car.home[4].origin.x * 0.317 + car.home[4].origin.z * 0.731
		car.mat.set_shader_parameter("own", fposmod(roundf(own * 64.0) / 64.0, 1.0))
		car.body.ground_at = Callable()
		car.body.place(Vector2.ZERO, n["yaw"])
		car.body.p = n["at"] + car.body.fwd() * car.body.weight_at
		car.body.ground_at = walls.height
		car.body.place(car.body.p, n["yaw"])
		if car.flow >= 0:
			_flow().live.take(car.flow)
			_turn_out(car)
		else:
			walls.streets.take_car(car.home)
			hero.drop_circles_at(n["at"])
			for s in walls.near(n["at"], 1.0):
				if not s.car.is_empty() and is_same(s.car, car.home[3]): s.off = true
	near = {}
	_others_t = 0.0
	_stood = 0.0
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
	var turn := absf(angle_difference(city.yaw, car.body.yaw))
	_begin_glide(clampf(walk / 4.2 + 0.5, maxf(GLIDE, 0.5 + turn * 0.35), 1.8))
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
				far += p.distance_to(q) + (0.0 if walls.open(p, q, c.solid) else 25.0); p = q      # (between the cars beside it, if it can be)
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
		if _in_his_way(at.move_toward(to, 0.5)) or _goes_by(at.move_toward(to, 0.6)): break
		if d <= go: at = to; go -= d; _way.pop_front()
		else: at += (to - at) / d * go; go = 0.0
	hero.led(delta, Vector3(at.x, 0.0, at.y), NAN, false)
	hero.show_body(smoothstep(0.4, 1.0, city.cam.global_position.distance_to(hero.at + Vector3(0, 1.5, 0))))
	_traffic_round()
	_frame(delta)
	if (_way.is_empty() and not _in_his_way(_door)) or _t > 12.0:
		state = IN
		_t = 0.0
		_gather(true)
		for s in solids: walls._let_out(s)          # (some are parked half round a lamp post)


# from the door into the seat, down and out of sight, while the eye goes round behind
func _sit_down(delta: float) -> void:
	walls.work(4000 if _t > SIT else 2000)
	var u := clampf(_t / SIT, 0.0, 1.0)
	_lead(car, delta, u)
	_traffic_round()
	_frame(delta)
	if u >= 1.0 and walls.ready():
		hero.veil = 0.0
		hero.visible = false
		car.mat.set_shader_parameter("manned", 1.0)
		state = DRIVE
		_t = 0.0


# the traffic round the car, which the eye has to keep out of
func _traffic_round() -> void:
	var fl = _flow()
	_sleds = fl.live.sleds_near(car.body.p, 16.0, 0.0) if fl else []
	_boxes = _sleds.map(func(k): return k.solid)


# does a car of the traffic come through q within the next second?
func _goes_by(q: Vector2) -> bool:
	for k in _sleds:
		if k.speed() < 0.5: continue
		for t in 5:
			var d: Vector2 = q - k.p - k.v * 0.25 * t
			if absf(d.dot(k.fwd())) < k.half.x + 0.5 and absf(d.dot(k.right())) < k.half.y + 0.5: return true
	return false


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
	_view = Vector2(_from.basis.x.x, _from.basis.x.z).angle() - PI * 0.5
	_view_off = NAN
	_view_v = 0.0
	_by_way = absf(_from.basis.z.y) < 0.75      # (not if he looks up at the towers)


func _half() -> Vector2:
	return Vector2(float(car.k["long"]), float(car.k["wide"])) * 0.5


# the eye on its way from where it was to where it belongs now; what it left moves with the car
func _glide_on(delta: float) -> void:
	if _glide < 1.0:
		_glide = minf(1.0, _glide + delta / _glide_s)
		var from := _from.origin + (car.drawn.origin - _from_at if car != null else Vector3.ZERO)
		_glide_eye(from, car.drawn.origin + Vector3(0, float(car.k["high"]) + 0.25, 0), delta)
	if not _by_way: return
	# on the way there the view goes to the car and by way of it, so it stays in the picture: as a spring would take it, no faster
	# than WHIRL, until it is where it belongs
	var eye: Transform3D = city.cam.global_transform
	var own := Vector2(eye.basis.x.x, eye.basis.x.z).angle() - PI * 0.5
	if is_nan(_view_off): _view_off = wrapf(_view - own, -PI, PI)
	var to := wrapf(Vector2(car.drawn.origin.x - eye.origin.x, car.drawn.origin.z - eye.origin.z).angle() - own, -PI, PI) * (1.0 - smoothstep(0.35, 0.75, _glide))
	var off := wrapf(to - _view_off, -PI, PI)
	if absf(off) > 2.4 and off * _view_v < 0.0: off -= TAU * signf(off)          # (on round the way it has begun)
	_view_v = clampf(_view_v + (off * 100.0 - _view_v * 20.0) * delta / (1.0 + 20.0 * delta + 100.0 * delta * delta), -WHIRL, WHIRL)
	# (and no faster than that with what the camera turns by itself meanwhile)
	_view += clampf(wrapf(own + _view_off + _view_v * delta - _view, -PI, PI), -WHIRL * delta, WHIRL * delta)
	_view_off = wrapf(_view - own, -PI, PI)
	city.cam.global_basis = Basis(Vector3.UP, -_view_off) * eye.basis
	if _glide >= 1.0 and absf(_view_off) < 0.001 and absf(_view_v) < 0.02: _by_way = false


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
	at.y += walls.lift(at, solids) * smoothstep(0.0, 0.2, _glide) * (1.0 - smoothstep(0.85, 1.0, _glide))
	city.cam.global_transform = Transform3D(to.basis, at)
	city.cam.fov = lerpf(_from_fov, city.cam.fov, u)


# ------------------------------------------------------------------ driving

# The keys, as the car's pedals and wheel: W is gas and S the brake, and S standing still is reverse. While the cursor is
# free (a card or the map is open, or another window) and no key is down, the car brakes and stands: it never drives itself. A
# controller needs no cursor: with it in hand only a card, the map or another window does that.
func _hands() -> void:
	var b = car.body
	var go := 1.0 if held.has("gas") or city.walk_key(KEY_W, "KeyW") or city.walk_key(KEY_UP, "ArrowUp") else 0.0
	var stop := 1.0 if held.has("brake") or city.walk_key(KEY_S, "KeyS") or city.walk_key(KEY_DOWN, "ArrowDown") else 0.0
	var turn := 0.0
	if held.has("left") or city.walk_key(KEY_A, "KeyA") or city.walk_key(KEY_LEFT, "ArrowLeft"): turn += 1.0
	if held.has("right") or city.walk_key(KEY_D, "KeyD") or city.walk_key(KEY_RIGHT, "ArrowRight"): turn -= 1.0
	var hand: bool = held.has("hand") or city.walk_key(KEY_SPACE, "Space")
	if not city._keys_blocked() and not city.walk_desk:
		go = maxf(go, city.pad_pull(JOY_AXIS_TRIGGER_RIGHT))
		stop = maxf(stop, city.pad_pull(JOY_AXIS_TRIGGER_LEFT))
		turn = clampf(turn - city.pad_wheel(), -1.0, 1.0)
		hand = hand or city.pad_down(JOY_BUTTON_A)
	var mine := state != STOPPING
	if state == STOPPING: go = 0.0; stop = 1.0; turn = 0.0
	elif city.walk_paged and not city.walk_hold and (city.walk_desk or not city.pad_last or city.pads().is_empty()) and go + stop + absf(turn) == 0.0 and not hand:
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
		b.gas = stop * (1.0 - go) if may_reverse else 0.0
		b.brake = go if may_reverse else 1.0
	else:
		b.gas = go * (1.0 - stop)
		b.brake = stop
		if go <= 0.0 and stop <= 0.0 and b.speed() < 0.4: b.brake = 0.3      # (it stands where it stops)
	b.steer = turn
	b.hand = hand


func _drive(delta: float) -> void:
	walls.want(car.body.p, 60.0 + car.body.speed() * 2.0)
	walls.work(FILE_US if car.body.speed() < 25.0 else FILE_US * 2)
	_hands()
	_advance(delta)
	if _thump > 0.8: city.pad_shake(clampf(_thump / 10.0, 0.15, 1.0))
	_thump = 0.0
	_frame(delta)
	hero.carry(car.drawn.origin)
	_tell({"on": true, "mph": int(roundf(car.body.speed() * 2.23694))})
	if state == STOPPING and (car.body.speed() < 0.25 or _t > 9.0): _get_out()


# the fixed steps that have come due
func _advance(delta: float) -> void:
	acc += minf(delta, 0.1)
	var fl = _flow()
	if fl:
		_sleds = fl.live.sleds_near(car.body.p, 12.0 + float(car.k["long"]) * 0.5 + car.body.speed() * delta, int(acc / Body.STEP) * Body.STEP)
		# (one that slides well away from this car finds its own way: flow_live.gd _slide, with what is round it)
		_sleds = _sleds.filter(func(k): return not k.hit_it or k.p.distance_to(car.body.p) < float(car.k["long"]) * 0.5 + k.half.x + 4.0)
		_boxes = _sleds.map(func(k): return k.solid)
	while acc >= Body.STEP:
		acc -= Body.STEP
		if script_.is_valid(): script_.call(car.body, _steps)
		one_step()
	if _sleds.is_empty(): return
	fl.live.struck(_sleds)
	for k in _sleds: k.stepped = k.hit_it; k.part = acc / Body.STEP


var _thump := 0.0                    # the hardest knock since the last frame

func one_step() -> void:
	_steps += 1
	var b = car.body
	b.step()
	_gather()
	var hit: float = walls.meet(b, solids, _half(), float(car.k["high"]))
	if not _sleds.is_empty():
		var li = _flow().live
		for k in _sleds:
			if k.hit_it: li.slide_step(k, Body.STEP, _boxes)
			else: k.step(Body.STEP); k.box()
		hit = maxf(hit, walls.meet(b, _boxes, _half(), float(car.k["high"])))
	_thump = maxf(_thump, hit)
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
			if o.kind == Walls.RING and o.lo < 1.0 and o.hi > 1.0 and o.box.has_point(m) and Walls.within(m, o.pts): bad = true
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
	eye.place(car, solids if _boxes.is_empty() else solids + _boxes, delta)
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
			if not _fits(at, f, Vector2(0.6, 0.25)) or not flow.live.free_at(at, float(car.k["long"]) * 0.5 + 6.0): continue
			b.place(at + f * b.weight_at, heading)
			_good = [b.p, b.yaw]
			_draw(car, 1.0)
			_gather(true)
			city.yaw = heading
			city.walk_pitch = Eye.level(car.model)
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


# the eye begins its way back to the walker's shoulder
func _back_on_foot() -> void:
	state = OUT
	hero.let_go = true                      # (the handbrake still held is no jump, nor the gas a line)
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
	# (where something has come to stand over its middle no way out is open: then any free place)
	for open in [true, false]:
		for ring in 24:
			for i in 12 + ring * 2:
				var a := TAU * i / (12 + ring * 2)
				var q := m + Vector2(cos(a), sin(a)) * (hz + 0.3 + ring * 0.8)
				if _may_stand(q, m, mine, open): return q
	var last: Vector3 = hero._clear_spot(Vector3(m.x, 0.0, m.y))
	return Vector2(last.x, last.z)


func _may_stand(q: Vector2, from: Vector2, mine, open := true) -> bool:
	return walls.room(q, 0.36, mine) and (not open or walls.open(from, q, mine)) and not _in_box(q, car, 0.34) \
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
	_sleds = []; _boxes = []
	_others_t = 0.0
	_show(car, 1.0)
	_seat_view(car, false)
	car.mat.set_shader_parameter("manned", 0.0)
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
		if c.body.p.distance_to(at) <= far: continue
		if c.home.is_empty(): far = c.body.p.distance_to(at); who = c; continue      # (one of the traffic's)
		var h: Vector3 = c.home[4].origin
		var there := Vector2(h.x, h.z)
		if there.distance_to(at) < 150.0 or left.any(func(o): return o.body.p.distance_to(there) < 9.0): continue
		far = c.body.p.distance_to(at); who = c
	if who == null: return
	left.erase(who)
	if who.solid: who.solid.off = true
	hero.drop_circles(who.circles)
	_others_t = 0.0
	if who.home.is_empty():
		if who.flow >= 0 and _flow(): _flow().live.give_back(who.flow)
		who.node.queue_free()
		return
	walls.streets.take_car(who.home, true)
	# and it is in the way there again
	var t: Transform3D = who.home[4]
	var place := Vector2(t.origin.x, t.origin.z)
	var found := false
	for k in walls.grid.get(Vector2i((place / Walls.CELL).floor()), []):
		if not k.car.is_empty() and is_same(k.car, who.home[3]): k.off = false; found = true
	if not found: walls._stand(who.home[0], t)[0].car = who.home[3]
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
	c.mat.set_shader_parameter("axles", axles_of(c.k))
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
	# (a people carrier has the cab's body without the light on its roof, and so has the one that threw its shadow while it was parked)
	shade.mesh = mesh
	if model == "car_taxi" and paint.r - paint.b <= 0.45 and walls.streets != null and walls.streets._mid.has(model): shade.mesh = walls.streets._mid[model][1]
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


# front and rear, metres back from the middle. The mixer has two at the rear, which the body (car_body.gd) has as one between them.
static func axles_of(k: Dictionary) -> Vector3:
	var rear: float = float(k["wheelbase"]) - float(k["axle"])
	var twin: float = k.get("twin", 0.0)
	return Vector3(-float(k["axle"]), rear - twin, rear + twin)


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
	if c.k.has("twin"): c.mat.set_shader_parameter("tip", at[4])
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
	return Basis(Vector3.RIGHT, deg_to_rad(-58.0 if model in ["car_truck", "car_mixer", "car_bus"] else -24.0))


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
	skin.set_shader_parameter("top", minf((k["brow"] as Vector3).y + 0.04, seat.y + 0.75))      # (the sky is free above)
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
	if k.has("helm"): wheel.position = seat - Vector3(0, k["helm"].x, k["helm"].y)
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
	if city.pad_last and not what.is_empty(): what["pad"] = city.pad_make()
	if what == said: return
	said = what
	if city.has_method("_ride_say"): city._ride_say(what)

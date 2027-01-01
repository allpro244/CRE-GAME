# TRAFFIC THAT REACTS (DRIVING.md). A car of flow.gd is where the clock says. One that has something in its way, is waved down or is
# run into comes off the clock: it keeps its lap, its paint and its place in every list it is drawn from, and where it stands is
# worked out here and handed to the shader (life_place.gdshaderinc: live_tex). It brakes, waits, goes round what stands
# there, minds the lamps and the others, catches up, and is the clock's again once it is back where the clock has it, or while
# nobody sees it.
#
# A car the player drives off in is `taken`: it is not out until it is given back.
#
# Frame: payload metres (x east, y north), as flow.gd; Sled is in Godot's ground (x, -y), as drive.gd. Nothing runs while there is
# nothing to react to.
extends RefCounted

const CLOCK := preload("res://city_clock.gd")
const Kinds := preload("res://car_kinds.gd")
const Walls := preload("res://car_walls.gd")

const MOST := 256                # cars off the clock at once
const SEEN_M := 200.0            # metres from the eye within which a car looks where it goes (flow.gd keeps track of those nearer than 204)
const LOOK_S := 0.1              # how often each does
const CELL := 40.0
const PULL := 1.9                # m/s2 pulling away and stopping (loops.gd ACC, BRAKE), and the hardest a driver brakes
const SLOW := 2.8
const HARD := 7.5
const ROOM := 0.25               # metres beside what it passes
const GAP := 0.7                 # and what it keeps to what it stands behind, on top of ROOM and half its width (1.9 in all)
const OFF := 3.0                 # more, to what is not going to move: room to steer round it
const HEADWAY := 0.9             # seconds behind what it follows
const CATCH := 1.25              # how much over the street's pace it goes to catch up
const AROUND_S := 2.5            # seconds it waits behind what stands in the road before it goes round
const ROUND_V := 4.5             # m/s, going round
const DAZED := 2.5               # seconds it stands after it has been hit
const SKID := 7.0                # m/s2, tires sliding on dry asphalt (0.7 g)
const PATIENCE := 8.0            # seconds two that wait for each other do so before one makes room


# something in the street, as a driver sees it
class Thing:
	var p := Vector2.ZERO
	var f := Vector2(0, 1)           # the way it points
	var v := Vector2.ZERO
	var w := 0.0                     # turning left, radians a second
	var hl := 0.3
	var hw := 0.3
	var t := 0.0                     # when
	var c := -1                      # the car of the traffic it is; -1 none
	var off_clock := false
	var stands := false              # it is not going to move by itself
	var fast := 0.0


# a car off the clock
class Live:
	var c := 0
	var row := 0
	var s := {}
	var m := 0                       # its model
	var hl := 0.0
	var hw := 0.0
	var bike := false
	var turn := 5.0                  # metres: the tightest circle its middle goes round in
	var along := 0.0                 # metres along its path, of its middle
	var v := 0.0
	var a := 0.0
	var lat := 0.0                   # metres to the right of its lane
	var yaw := 0.0                   # and turned to the right of it
	var lat_to := 0.0
	var shift := 0.0                 # metres on from its place on the clock: the car ahead of it is gone for good
	var gap := INF                   # to what is ahead, when it last looked, and how hard that lets it pull away
	var calm := PULL
	var ahead: Thing = null
	var halt := false                # waved down
	var still := 0.0                 # seconds it has stood behind something
	var wait := 0.0                  # and behind something that only going round gets it past
	var lit := 0.0                   # until when its brake lights are on
	var dazed := 0.0
	var stuck := false               # it was knocked where it cannot drive on from: it stays while it is seen
	var late := 0.0                  # metres behind its place on the clock
	var rest := 0.0                  # seconds it has lain still after it was hit
	var rev := 0.0                   # metres still to back up, and behind what it has done so already
	var backed: Thing = null
	var ways := 0                    # how often it has made way for another
	var back_in := Vector2.ZERO      # going round: where its nose is in its lane again
	var hop := 0.0                   # a cyclist, out of the way: seconds
	var blind := -1                  # the one it has waited for too long, and until when it does not
	var blind_t := 0.0
	var tried := 0.0
	var look := 0.0                  # when it looks again, whether it just has, and what it saw
	var looked := false
	var by := []
	var t := 0.0
	var sled: Sled = null            # sliding
	var thing := Thing.new()


# a car of the traffic as the driven one runs into it (car_walls.gd meet): a flat thing with its tires locked
class Sled:
	var c := 0
	var k := {}
	var p := Vector2.ZERO
	var yaw := 0.0
	var v := Vector2.ZERO
	var w := 0.0
	var turn_i := 2000.0
	var half := Vector2(2.4, 0.9)
	var hit_it := false
	var solid: Walls.Solid
	var solids := []                 # what it can slide into, and where that was looked up
	var solids_at := Vector2.INF
	var stepped := false             # drive.gd has moved it on this frame
	var part := 1.0                  # of a step, as drive.gd draws
	var was := Vector3.ZERO

	func fwd() -> Vector2: return Vector2(-sin(yaw), -cos(yaw))
	func right() -> Vector2: return Vector2(cos(yaw), -sin(yaw))
	func middle() -> Vector2: return p
	func speed() -> float: return v.length()
	func speed_at(at: Vector2) -> Vector2: return v + Vector2(at.y - p.y, p.x - at.x) * w
	func give(at: Vector2, n: Vector2) -> float:
		var arm := (at.y - p.y) * n.x - (at.x - p.x) * n.y
		return 1.0 / float(k["mass"]) + arm * arm / turn_i
	func hit(at: Vector2, j: Vector2, _up := 0.0) -> void:
		v += j / float(k["mass"])
		w += ((at.y - p.y) * j.x - (at.x - p.x) * j.y) / turn_i
		hit_it = true
	func step(dt: float) -> void:
		was = Vector3(p.x, p.y, yaw)
		if hit_it:
			v = v.move_toward(Vector2.ZERO, SKID * dt)
			w = move_toward(w, 0.0, SKID * 0.6 * dt)
		p += v * dt
		yaw += w * dt
	func box() -> void: Walls.turn_box(solid, p, right(), half.y, half.x)


var flow
var on := {}                         # car -> Live
var taken := {}                      # cars that somebody drives, or left somewhere
var things: Array = []               # what drive.gd has in the street: [Thing]
var people                           # people.gd, for those who cross
var walls = null                     # car_walls.gd, for room to go round
var sleds := {}                      # car -> Sled, those near the driven car
var awake := false                   # anything of `things` near the eye?
var spent := 0                       # microseconds this frame (checks)
var hits := 0
var why := ""

var _seen := {}                      # car -> Thing: those on the clock near the eye
var _free := range(MOST)
var _cells := {}                     # CELL squares -> [Thing], looked up afresh every LOOK_S: those on the clock,
var _cells_off := {}                 # and all the rest
var _ring := PackedInt32Array()
var _ring_at := 0
var _due := 0.0
var _round_t := 0.0
var _img: Image
var _tex: ImageTexture
var _flip := false                   # car_tex has to be sent again
var _t := 0.0
var _wake_t := 0.0
var _lists: Array = []               # [MultiMeshInstance3D, model]: the shadow, the dark and the far look of those off the clock


func begin(f) -> void:
	flow = f
	_img = Image.create(MOST, 2, false, Image.FORMAT_RGBAF)
	_tex = ImageTexture.create_from_image(_img)
	flow._tex["live_tex"] = _tex


# flow.gd, once its meshes and rows are there: what casts the shadow of these, the dark under them, and the cars themselves far off
# (their chunks' would be left out of the picture with the chunk they should be in)
func lists() -> void:
	var all := AABB(Vector3(-1e4, -5, -1e4), Vector3(2e4, 30, 2e4))
	for m in flow.MODELS.size():
		if flow.meshes[m][0] == null or not (flow.car_kind[0].has(m) or flow.car_kind[1].has(m)): continue
		for what in 3:
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			mm.use_custom_data = true
			mm.use_colors = true
			mm.mesh = [flow.meshes[m][4] if flow.meshes[m][4] != null else flow.meshes[m][2], flow._square, flow.meshes[m][2]][what]
			mm.instance_count = MOST
			mm.visible_instance_count = 0
			var mi: MultiMeshInstance3D = flow._instance(mm, m + (flow.MODELS.size() if what == 1 else 0), all, flow.LIGHT_M if what == 2 else 0.0, 1.0e9)
			mi.position = Vector3.ZERO
			mi.visible = false
			if what == 0: mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY
			_lists.append([mi, m])


func busy() -> bool:
	return awake or not on.is_empty()


# is there anything to react to where the camera is now? (asked while life stands still: shell.gd)
func wanted() -> bool:
	return not on.is_empty() or _by_the_eye(flow.get_viewport().get_camera_3d().global_position)


func _by_the_eye(at: Vector3) -> bool:
	var eye := Vector2(at.x, -at.z)
	return at.y < SEEN_M and things.any(func(o): return o.p.distance_squared_to(eye) < (SEEN_M + 60.0) * (SEEN_M + 60.0))


# ------------------------------------------------------------------ on and off the clock

func live(c: int) -> Live:
	if on.has(c): return on[c]
	if flow.car_state[c] <= 0 or (_free.is_empty() and not _make_room()): return null
	var l := Live.new()
	l.c = c
	l.row = _free.pop_back()
	l.s = flow.slots[flow.car_slot[c]]
	l.m = flow._kind(c)
	l.hl = flow.HALF[l.m]; l.hw = flow.WIDE[l.m]
	l.bike = l.hw < 0.5
	l.turn = 2.5 if l.bike else float(Kinds.of(_as(flow.MODELS[l.m]))["circle"]) * 0.5 - l.hw
	l.t = CLOCK.now()
	var q := _clock(c, l.t)
	l.along = q.x; l.v = q.y
	l.thing.c = c
	l.thing.off_clock = true
	l.thing.hl = l.hl; l.thing.hw = l.hw
	on[c] = l
	_seen.erase(c)
	_lay(l)
	_file(_cells_off, l.thing)
	_mark(c)
	return l


# (the concrete mixer, which nobody drives, is a truck)
static func _as(model: String) -> String: return "car_truck" if model == "car_mixer" else model


func off(c: int) -> void:
	var l: Live = on.get(c)
	if l == null: return
	on.erase(c)
	sleds.erase(c)
	# (still there for all who look this instant: _round asks it again within a tenth of a second)
	var q: Array = flow.place_at(c, l.t)
	var o := Thing.new()
	o.c = c; o.p = q[0]; o.f = q[1]; o.fast = q[2]; o.v = o.f * o.fast
	o.hl = l.hl; o.hw = l.hw; o.t = l.t
	_seen[c] = o
	_file(_cells, o)
	_free.append(l.row)
	_mark(c)


# all of them: the eye is too high to see them react (flow.gd _pool)
func rest() -> void:
	for c in on.keys(): off(c)
	if _flip: _send()


# Not out from now on: the player has it. Those of its platoon that drove behind it close up.
func take(c: int) -> void:
	var now: float = CLOCK.now()
	var s: Dictionary = flow.slots[flow.car_slot[c]]
	var at: float = on[c].along if on.has(c) else _clock(c, now).x
	var room: float = 2.0 * flow.HALF[flow._kind(c)] + 2.1
	for o in on.values() + _seen.values():
		var b: int = o.c
		if b == c or flow.slots[flow.car_slot[b]]["loop"] != s["loop"]: continue
		var back: float = fposmod(at - (on[b].along if on.has(b) else _clock(b, now).x), s["len"])
		if back > 45.0: continue
		var l := live(b)
		if l: l.shift += room
	off(c)
	taken[c] = true
	_seen.erase(c)
	flow._found.erase(c)
	flow.in_pool.erase(c)
	flow.car_state[c] = -absi(flow.car_state[c])
	_mark(c)
	_send()


# the town may have it again, where the clock has it and nobody looks (flow.gd _settle)
func give_back(c: int) -> void:
	if taken.erase(c): flow._todo.append(c)


func _mark(c: int) -> void:
	var col: Color = flow.car_paint[c]
	flow._car_img.set_pixel(c % flow.TEX_W, c / flow.TEX_W, Color(col.r, col.g, col.b, alpha(c)))
	_flip = true


# what car_tex says of a car: its state, and its column here
func alpha(c: int) -> float:
	return maxi(0, flow.car_state[c]) + (4 * (on[c].row + 1) if on.has(c) else 0)


# one that nobody sees goes back to its place on the clock, to make room, or else the farthest
func _make_room() -> bool:
	var far := -1
	var most := 0.0
	var eye := Vector2(flow.eye.x, -flow.eye.z)
	for c in on.keys():
		if _hidden(on[c]): off(c); return true
		var d: float = on[c].thing.p.distance_squared_to(eye)
		if d > most and not on[c].halt: most = d; far = c
	if far < 0: return false
	off(far)
	return true


# neither where it is nor where it ought to be can be seen, and nothing stands there
func _hidden(l: Live) -> bool:
	if l.halt or l.hop > 0.0 or (l.sled != null and l.sled.v.length() > 0.1): return false
	var cam: Camera3D = flow.get_viewport().get_camera_3d()
	if cam == null: return true
	var home: Vector2 = flow.place_on(l.s, l.m, _clock(l.c, l.t).x)[0]
	for q: Vector2 in [l.thing.p, home]:
		var g := Vector3(q.x, 1.0, -q.y)
		if g.distance_to(cam.global_position) < 20.0 or flow._on_screen(cam, g): return false
	for o: Thing in things:
		if o.p.distance_to(home) < o.hl + l.hl + 2.0: return false
	for c in on:
		var o: Thing = on[c].thing
		if o != l.thing and o.p.distance_to(home) < o.hl + l.hl + 2.0: return false
	return true


# ------------------------------------------------------------------ every frame

# [metres along its lap, m/s] where the clock has car c
func _clock(c: int, when: float) -> Vector2:
	var s: Dictionary = flow.slots[flow.car_slot[c]]
	var t: float = when - s["t0"]
	var cyc := floori(t / flow.CYCLE)
	var ph: float = t - cyc * flow.CYCLE
	var k: int = (s["drive"] + posmod(flow.car_i[c] + cyc, s["n"]) * flow.CYCLE + int(ph)) * 2
	var u: float = ph - int(ph)
	var d: PackedFloat32Array = flow.drive
	return Vector2(flow.cubic_interpolate_hermite(d[k], d[k + 1], d[k + 2], d[k + 3], u), lerpf(d[k + 1], d[k + 3], u))


# metres it is behind its place on the clock (less than half a lap either way)
func _late(l: Live, clock: float) -> float:
	var long: float = l.s["len"]
	return wrapf(clock + l.shift - l.along, -long * 0.5, long * 0.5)


func step() -> void:
	var now: float = CLOCK.now()
	var dt := clampf(now - _t, 0.0, 0.1)
	_t = now
	if things.is_empty() and on.is_empty(): awake = false; return
	var t0 := Time.get_ticks_usec()
	_wake_t -= dt
	if _wake_t <= 0.0:
		_wake_t = 0.3
		awake = _by_the_eye(flow.eye)
	if not busy(): return
	_round(now, dt)
	for c in on.keys():
		var l: Live = on[c]
		if l.stuck: _stay(l, dt, now)
		elif l.sled != null: _slide(l, dt, now)
		else: _drive(l, minf(dt, now - l.t), now)      # (one that comes off the clock this frame is where it belongs already)
		if on.has(c):
			_lay(l)
			if l.bike: _keep_out(l)
	_send()
	spent = Time.get_ticks_usec() - t0


func _send() -> void:
	if flow == null or flow._car_tex == null: return
	if _flip:
		flow._car_tex.update(flow._car_img)
		_flip = false
		for e in _lists:
			var mm: MultiMesh = e[0].multimesh
			var n := 0
			for c in on:
				if on[c].m != e[1]: continue
				var row: int = flow.car_row[absi(flow.car_state[c]) - 1][c]
				mm.set_instance_transform(n, Transform3D())
				mm.set_instance_color(n, Color.WHITE)
				mm.set_instance_custom_data(n, Color(row / 1024, row % 1024, 1.0, 0.0))
				n += 1
			mm.visible_instance_count = n
			e[0].visible = n > 0
	if on.is_empty(): return
	for c in on:
		var l: Live = on[c]
		var o := l.thing
		_img.set_pixel(l.row, 0, Color(o.p.x, o.p.y, atan2(o.f.y, o.f.x), l.along))
		# (half a second at least, and with some slack, or they flicker as it creeps up)
		if l.a < -0.7 or l.v < 0.5 or (l.t < l.lit and (l.a < -0.2 or l.v < 0.8)): l.lit = l.t + 0.5
		_img.set_pixel(l.row, 1, Color(o.v.x, o.v.y, o.w, 1.0 if l.t < l.lit else 0.0))
	_tex.update(_img)


# flow.gd place_at, for one off the clock
func place_at(c: int, when: float) -> Array:
	var o: Thing = on[c].thing
	return [o.p + o.v * clampf(when - o.t, -0.2, 3.0), o.f, o.fast]


# where it stands now
func _lay(l: Live) -> void:
	var o := l.thing
	var was := o.f
	if l.sled != null:
		var k := l.sled
		var at := k.was.lerp(Vector3(k.p.x, k.p.y, k.yaw), k.part)
		o.p = Vector2(at.x, -at.y)
		o.f = Vector2(-sin(at.z), cos(at.z))
		o.v = Vector2(k.v.x, -k.v.y)
		o.w = k.w
	else:
		var q: Array = flow.place_on(l.s, l.m, l.along)
		var d: Vector2 = q[1]
		var r := Vector2(d.y, -d.x)
		o.p = q[0] + r * l.lat
		o.f = d * cos(l.yaw) + r * sin(l.yaw)
		o.v = o.f * l.v
		o.w = was.angle_to(o.f) / maxf(l.t - o.t, 0.004) if o.t > 0.0 and l.v > 0.1 else 0.0
	o.t = l.t
	o.fast = o.v.length()
	o.stands = l.stuck or l.halt or l.sled != null or l.dazed > 0.0 or l.wait > 20.0 or l.still > 50.0


static func _file(cells: Dictionary, o: Thing) -> void:
	var k := Vector2i((o.p / CELL).floor())
	if cells.has(k): cells[k].append(o)
	else: cells[k] = [o]


# those near `me` or ahead of it
func _near(me: Thing, reach: float, all: bool) -> Array:
	var out := []
	var box := Rect2(me.p, Vector2.ZERO).expand(me.p + me.f * reach).grow(14.0)
	for x in range(floori(box.position.x / CELL), floori(box.end.x / CELL) + 1):
		for y in range(floori(box.position.y / CELL), floori(box.end.y / CELL) + 1):
			var k := Vector2i(x, y)
			for o: Thing in _cells_off.get(k, []): _if_near(out, me, o, reach)
			if all: for o: Thing in _cells.get(k, []): _if_near(out, me, o, reach)
	return out


func _if_near(out: Array, me: Thing, o: Thing, reach: float) -> void:
	if o == me or (o.c >= 0 and (o.c == me.c or flow.car_state[o.c] <= 0 or o.off_clock != on.has(o.c))): return
	var d := o.p - me.p
	var a := d.dot(me.f)
	if a > reach + me.hl + o.hl + o.fast * 2.0: return
	if a < me.hl - o.hl and (o.fast < 1.0 or o.v.dot(d) >= 0.0): return
	out.append(o)


# the cars on the clock near the eye, each ten times a second: has one of them anything in its way?
func _round(now: float, dt: float) -> void:
	_round_t += dt
	if _round_t >= LOOK_S or _ring.is_empty():
		_round_t = 0.0
		_cells = {}; _cells_off = {}
		for c in _seen.keys():
			if now - _seen[c].t > 0.6: _seen.erase(c)
			else: _file(_cells, _seen[c])
		for o in things: _file(_cells_off, o)
		for c in on: _file(_cells_off, on[c].thing)
		if people:
			for o in people.on_road(now): _file(_cells_off, o)
		_ring = PackedInt32Array()
		_ring_at = 0
		for c in flow.in_pool:
			if flow.in_pool[c] < SEEN_M and not on.has(c) and flow.car_state[c] > 0: _ring.append(c)
		_due = 0.0
	# (spread evenly over the tenth of a second)
	_due += _ring.size() * dt / LOOK_S + 0.5
	while _ring_at < _ring.size() and _ring_at < _due:
		var c := _ring[_ring_at]
		_ring_at += 1
		if on.has(c) or flow.car_state[c] <= 0: continue
		var k := _clock(c, now)
		var s: Dictionary = flow.slots[flow.car_slot[c]]
		var m: int = flow._kind(c)
		var q: Array = flow.place_on(s, m, k.x)
		var o: Thing = _seen.get(c)
		if o == null:
			o = Thing.new()
			o.c = c
			o.hl = flow.HALF[m]; o.hw = flow.WIDE[m]
			_seen[c] = o
			_file(_cells, o)
		o.p = q[0]; o.f = q[1]; o.fast = k.y; o.v = o.f * k.y; o.t = now
		_mind(c, o, s, m, k, now)


# one on the clock: does it have to brake for anything that is not?
func _mind(c: int, o: Thing, s: Dictionary, m: int, k: Vector2, now: float) -> void:
	var reach := 9.0 + k.y * 1.2 + k.y * k.y / 5.0
	var near := _near(o, reach, false)
	if m == flow.MODELS.find("car_bike") and _duck(c, o): return
	if near.is_empty(): return
	var i := near.size()
	while i > 0:
		i -= 1
		# (one of its own way that is back where the clock has it drives as if it had never left it)
		var b: int = near[i].c
		if b >= 0:
			var l: Live = on[b]
			if l.s["loop"] == s["loop"] and absf(l.late) < 0.3 and absf(l.lat) < 0.3 and not near[i].stands: near.remove_at(i)
	if near.is_empty(): return
	var hit := _ahead(c, s, m, k.x, k.y, 0.0, near, reach, now)
	if hit.is_empty(): return
	var a := _follow(k.y, hit[0] - (OFF if hit[2].stands and hit[0] > OFF else 0.0), hit[1])
	if a > -0.5: return
	var l := live(c)
	if l: l.gap = hit[0]; l.ahead = hit[2]; l.calm = a; l.look = LOOK_S


# What is in the way on the path ahead: [metres from its nose, how fast that goes along the way, the Thing], or []. What goes the
# same way or stands is met where it is; what crosses, where it will be. `trail`: the way its nose goes, a point a metre, where that
# is not its lane.
func _ahead(c: int, s: Dictionary, m: int, along: float, v: float, lat: float, near: Array, reach: float, now: float, trail := PackedVector2Array()) -> Array:
	var room: float = flow.WIDE[m] + ROOM
	var x: float = along + flow.HALF[m]
	var aside: float = lat - flow.LEFT[m]
	var live_c := on.has(c)
	var steps := int(reach * 0.5) + 1 if trail.is_empty() else (trail.size() - 1) / 2
	var p: Vector2 = flow._path(s, x) if trail.is_empty() else trail[0]
	for i in steps:
		var q: Vector2 = flow._path(s, x + i * 2.0 + 2.0) if trail.is_empty() else trail[i * 2 + 2]
		var d := (q - p).normalized()
		var side := Vector2(d.y, -d.x) * (aside if trail.is_empty() else 0.0)
		var gone := i * 2.0
		for o: Thing in near:
			var along_v: float = o.v.dot(d)
			var crosses := o.fast > 2.0 and absf(along_v) < 0.7 * o.fast
			# (of two that would meet in a junction only one gives way)
			if crosses and o.c >= 0 and (not live_c or (o.off_clock and o.c > c)): continue
			var at := o.p + o.v * clampf(now - o.t + (gone / maxf(v, 3.0) if crosses else 0.0), 0.0, 5.0)
			if not _touches(p + side, at, o, room): continue
			if crosses: return [maxf(0.0, gone - 1.5), 0.0, o]
			# (to the decimetre: a car creeping up does it evenly)
			var a := maxf(0.0, gone - 2.0); var b := gone
			for j in 5:
				var mid := (a + b) * 0.5
				var n: Vector2 = flow._path(s, x + mid) + side if trail.is_empty() else trail[int(mid)].lerp(trail[int(mid) + 1], mid - int(mid))
				if _touches(n, at, o, room): b = mid
				else: a = mid
			return [b, along_v, o]
		p = q
	return []


static func _touches(q: Vector2, at: Vector2, o: Thing, room: float) -> bool:
	var e := q - at
	return absf(e.dot(o.f)) < o.hl + room and absf(e.cross(o.f)) < o.hw + room


# m/s2 for a car at v with something `gap` ahead that goes at `vo` (Treiber's intelligent driver, the part that minds the car ahead)
static func _follow(v: float, gap: float, vo: float) -> float:
	var want := GAP + maxf(0.0, v * HEADWAY + v * (v - vo) / (2.0 * sqrt(PULL * SLOW)))
	var u := want / maxf(gap, 0.05)
	return clampf(PULL * (1.0 - u * u), -HARD, PULL)


func _drive(l: Live, dt: float, now: float) -> void:
	l.t = now
	if l.dazed > 0.0:
		l.dazed -= dt
		l.v = 0.0; l.a = 0.0
		if l.dazed <= 0.0: l.stuck = not _way(l, 0.0, 14.0)[1]
		return
	var clock := _clock(l.c, now)
	var late := _late(l, clock.x) - l.v * dt       # (its place is still the last frame's)
	l.late = late - l.shift
	if l.bike and l.hop > 0.0:
		l.hop -= dt
		var was := l.lat
		l.lat = move_toward(l.lat, l.lat_to, 4.5 * dt)
		l.by = _near_by(l, 12.0)
		if _scrapes(l): l.lat = was
		if l.hop <= 0.0: l.lat_to = 0.0
	if l.rev > 0.0:
		_back_up(l, dt)
		return
	l.look -= dt
	l.looked = false
	if l.look <= 0.0 or (l.v > 0.05 and l.gap < 2.0 + l.v * 0.6): _look(l, now)
	# how fast it would go with the street to itself
	var i: int = l.s["route"] + int(fposmod(l.along + l.v * 0.3, l.s["len"]) * 0.5)
	var most: float = flow.limit[i]
	var aside := _aside(l)
	if aside: most = minf(most, ROUND_V)
	if l.bike: most = minf(most, 7.5 / CATCH)      # (loops.gd BIKE_V, going its fastest)
	var a: float
	if absf(late) < 8.0 and not aside:
		# the last few metres it eases into its place on the clock
		a = clampf((_clock(l.c, now + 0.05).y - clock.y) / 0.05 + (clock.y - l.v) * 2.0 + late, -SLOW, PULL * 1.5)
		if l.v > most * CATCH + 1.0: a = minf(a, -1.0)
	else:
		a = clampf(((most * CATCH if late > 0.0 else most * 0.6) - l.v) * 1.5, -SLOW, PULL)
	a = minf(a, l.calm)
	if l.halt: a = minf(a, -6.0)
	l.a = a
	l.v = maxf(0.0, l.v + a * dt)
	var go := l.v * dt
	if l.gap < INF:
		go = minf(go, maxf(0.0, l.gap - 0.05))
		l.gap -= go - (maxf(0.0, l.ahead.v.dot(l.thing.f)) * dt if l.ahead else 0.0)
	if go < l.v * dt: l.v = go / maxf(dt, 1e-4)
	# towards its lane, or round what stands in it, no tighter than a car turns
	var was := Vector3(l.along, l.lat, l.yaw)
	_steer(l, go)
	if absf(l.yaw) > 0.02 and go > 0.0 and _scrapes(l): l.along = was.x; l.lat = was.y; l.yaw = was.z; l.v = 0.0
	if l.halt: l.still = 0.0; l.wait = 0.0; return
	l.still = l.still + dt if l.v < 0.3 and l.gap < 8.0 else maxf(0.0, l.still - dt * 3.0)
	# back where the clock has it, or out of sight: the clock's again
	if l.hop > 0.0: return
	if l.shift == 0.0 and absf(late) < 0.02 and absf(l.lat) < 0.02 and absf(l.yaw) < 0.01 and absf(l.v - clock.y) < 0.05 and l.calm > -0.1: off(l.c)
	elif l.looked and _hidden(l): off(l.c)


static func _aside(l: Live) -> bool:
	return l.lat_to != 0.0 or absf(l.lat) > 0.3 or absf(l.yaw) > 0.2


# (as far turned as it can still straighten up from by the time it is there, going round in no tighter a circle than it can)
static func _steer(l: Live, go: float) -> void:
	var e := l.lat_to - l.lat
	var to := signf(e) * minf(acos(maxf(0.68, 1.0 - absf(e) / (l.turn * 1.2))), absf(e) * 0.6)
	l.yaw = wrapf(l.yaw + clampf(to - l.yaw, -go / l.turn, go / l.turn), -PI, PI)
	l.along += go * cos(l.yaw)
	l.lat += go * sin(l.yaw)


# would the side of it, as it turns, go into what stands there, when it was clear of that before?
func _scrapes(l: Live) -> bool:
	if l.by.is_empty(): return false
	var q: Array = flow.place_on(l.s, l.m, l.along)
	var d: Vector2 = q[1]
	var r := Vector2(d.y, -d.x)
	var p: Vector2 = q[0] + r * l.lat
	var f := d * cos(l.yaw) + r * sin(l.yaw)
	for o: Thing in l.by:
		if o.p.distance_squared_to(p) < 100.0 and _boxes_meet(p, f, l.hl + 0.05, l.hw + 0.1, o) and not _boxes_meet(l.thing.p, l.thing.f, l.hl + 0.05, l.hw + 0.1, o): return true
	return false


func _look(l: Live, now: float) -> void:
	# (a queue that stands has time; and not all in the same frame)
	l.look = LOOK_S * (2.5 if l.still > 3.0 else 1.0) * (0.9 + 0.2 * fposmod(l.c * 0.618, 1.0))
	l.looked = true
	var reach := 9.0 + l.v * 1.2 + l.v * l.v / 5.0
	var near := _near(l.thing, reach, true)
	if l.bike: _duck(l.c, l.thing)
	if l.blind >= 0 and now < l.blind_t: near = near.filter(func(o): return o.c != l.blind)
	l.by = near if absf(l.lat) > 0.1 or l.lat_to != 0.0 or absf(l.yaw) > 0.02 else []
	var hit := _ahead(l.c, l.s, l.m, l.along, l.v, l.lat, near, reach, now, _way(l, l.lat_to, minf(reach, 16.0), false)[0] if _aside(l) else PackedVector2Array())
	l.gap = hit[0] if hit else INF
	if hit.is_empty() and l.v > 3.0: l.ways = 0; l.backed = null
	l.ahead = hit[2] if hit else null
	var line := _lamp(l, now)
	l.calm = PULL * 1.5
	# does it wait for what will not go by itself? (not for a lamp, nor for one that does)
	if hit.is_empty() or l.v > 0.3 or line < INF or not hit[2].stands or hit[2].fast > 0.3 or _queues(l, hit): l.wait = maxf(0.0, l.wait - l.look * 3.0)
	else: l.wait += l.look
	if hit:
		# (what stands there for good is stopped for a little further off, unless it only waits at the lamps)
		var o: Thing = hit[2]
		var room: float = hit[0]
		if o.c >= 0 and on.has(o.c):
			# one that comes round something towards it needs the road until it is back in its lane
			var b: Live = on[o.c]
			if b.lat_to != 0.0 and o.f.dot(l.thing.f) < -0.5: room = minf(room, (b.back_in - l.thing.p).dot(l.thing.f) - l.hl - 1.5)
			if l.still > PATIENCE and not o.stands and b.still > PATIENCE * 0.5 and b.ahead == l.thing: _make_way(l, b, now)
		l.calm = _follow(l.v, room - (OFF if o.stands and hit[0] > OFF and line > hit[0] + 30.0 and l.lat_to == 0.0 else 0.0), hit[1])
	if line < INF: l.calm = minf(l.calm, _follow(l.v, line + GAP - 0.05, 0.0))
	_go_round(l, hit, line, near)


# does what it waits behind only wait itself, for the one ahead of that?
func _queues(l: Live, hit: Array) -> bool:
	var o: Thing = hit[2]
	var from: float = l.along + hit[0] + 2.0 * o.hl + 0.5
	var near := _near(l.thing, hit[0] + 2.0 * o.hl + 14.0, true).filter(func(b): return b != o and b.f.dot(o.f) > 0.3)
	var next := _ahead(l.c, l.s, l.m, from, 3.0, 0.0, near, 8.0, l.t)
	return not next.is_empty() and not next[2].stands


# Two stand nose to nose, or across each other's way: one backs up, or squeezes by if there is room for that.
func _make_way(l: Live, b: Live, now: float) -> void:
	if _way(l, l.lat_to, 12.0, false, [b.thing])[1]:
		l.blind = b.c; l.blind_t = now + 4.0
	# (the one in its own lane, for choice)
	elif l.ways < 2 and l.rev <= 0.0 and b.rev <= 0.0 and (_behind(l) > 9.0 or _behind(b) < 9.0):
		l.rev = maxf(0.0, minf(9.0, _behind(l) - 2.0))
		l.ways += 1
	l.still = 0.0


# metres to the line it has to stop at, or INF
func _lamp(l: Live, now: float) -> float:
	var all = flow.lamps.get(l.s["loop"])
	if all == null or all[0].is_empty(): return INF
	var line: PackedFloat32Array = all[0]
	var x := fposmod(l.along + l.hl, l.s["len"])
	var i := line.bsearch(x - 0.6)
	var far := 0.0
	if i == line.size(): i = 0; far = l.s["len"]
	var g := line[i] + far - x
	if g > 60.0: return INF
	var p := fposmod(now - all[1][i], float(flow.CYCLE))
	var shut: float = all[2][i]
	if p < shut - (3.0 if l.v < 3.0 and g > 1.0 else 0.0):
		# (no room to come out on the other side: it waits this side)
		var past := fposmod(all[3][i] - line[i], l.s["len"])
		if l.ahead != null and g > 0.0 and l.ahead.fast < 2.0 and l.gap > g and l.gap < g + past + 2.0 * l.hl + 1.0: return g
		return INF
	if p < shut + 3.0 and p >= shut and g < l.v * l.v / 6.0: return INF
	if g < l.v * l.v / 12.0 - 0.5 or g < -0.5: return INF      # (over it already)
	return maxf(0.0, g)


# ------------------------------------------------------------------ round what stands there

# Something stands in the road: after a while it goes round, on the side that is free.
func _go_round(l: Live, hit: Array, line: float, near: Array) -> void:
	if l.bike and l.hop > 0.0: return
	if l.lat_to != 0.0:
		# back in once its own lane is free again
		var still := _near_by(l, 22.0).filter(func(o): return o.fast < 0.5)
		if _ahead(l.c, l.s, l.m, l.along - 2.0 * l.hl, 3.0, 0.0, still, 4.0 * l.hl + 9.0, l.t).is_empty() and _way(l, 0.0, 14.0, true, still)[1]: l.lat_to = 0.0
		return
	if hit.is_empty() or l.wait < AROUND_S or l.t < l.tried or l.halt: return
	var o: Thing = hit[2]
	if not o.stands or o.fast > 0.3 or line < INF: return
	l.tried = l.t + 0.7
	if l.backed != null and l.backed != o: l.backed = null
	var q: Array = flow.place_on(l.s, l.m, l.along + l.hl + hit[0] + l.hw + o.hl)
	var r := Vector2(q[1].y, -q[1].x)
	var half: float = absf(o.f.dot(r)) * o.hl + absf(o.f.cross(r)) * o.hw + l.hw + 0.45
	var mid: float = (o.p - q[0]).dot(r)
	var long: float = hit[0] + 2.0 * o.hl + 2.0 * l.hl + 6.0
	near = _near_by(l, long + 6.0)
	# (the nearer side first, and never the pavement: _way sees to that)
	var sides := [mid - half, mid + half]
	if absf(sides[1]) < absf(sides[0]): sides.reverse()
	for to: float in sides:
		if absf(to) > 5.5: continue
		var w := _way(l, to, long, true, near)
		why = "%s to %.1f: %s %s" % [why if to == sides[1] else "", to, w[1], w[0].size()]
		if not w[1] or not _gap_in(l, w[0], near): continue
		l.lat_to = to
		l.back_in = flow._path(l.s, l.along + l.hl + long + 4.0)
		l.gap = INF
		l.calm = PULL
		return
	why += " behind %.1f gap %.1f" % [_behind(l), hit[0]]
	# no room to steer: back a little first, once, if nobody is there
	if l.backed == null and hit[0] < OFF + 1.0 and _behind(l) > 5.0: l.rev = 3.5; l.backed = o


# all within `reach` of it, whichever way it points
func _near_by(l: Live, reach: float) -> Array:
	var out := []
	var p := l.thing.p
	for o: Thing in things:
		if o.p.distance_squared_to(p) < reach * reach: out.append(o)
	for c in on:
		var o: Thing = on[c].thing
		if o != l.thing and o.p.distance_squared_to(p) < reach * reach: out.append(o)
	for o: Thing in _seen.values():
		if o.p.distance_squared_to(p) < reach * reach: out.append(o)
	return out


# The way its nose goes if it steers for `to` metres beside its lane: [a point a metre, may it?]. Not over a kerb, not into anything.
func _way(l: Live, to: float, long: float, ask := true, near := []) -> Array:
	var g := Live.new()
	g.along = l.along; g.lat = l.lat; g.yaw = l.yaw; g.lat_to = to; g.turn = l.turn
	var out := PackedVector2Array()
	if ask and (walls == null or walls.streets == null): return [out, false]
	for i in int(long) + 2:
		var q: Array = flow.place_on(l.s, l.m, g.along)
		var d: Vector2 = q[1]
		var r := Vector2(d.y, -d.x)
		var f := d * cos(g.yaw) + r * sin(g.yaw)
		var p: Vector2 = q[0] + r * g.lat
		out.append(p + f * l.hl)
		for o: Thing in near:
			if o.fast < 0.5 and _boxes_meet(p, f, l.hl + 0.1, l.hw + 0.25, o): return [out, false]
		if ask and i % 2 == 0:
			var at := Vector2(p.x, -p.y); var ff := Vector2(f.x, -f.y); var half := Vector2(l.hl, l.hw + 0.1)
			if not walls.filed(at) or not walls.land(at): return [out, false]
			if i > 2 and walls.height(at.x + ff.x * l.hl, at.y + ff.y * l.hl) > 0.1: return [out, false]
			for o in walls.near(at, l.hl + 0.5):
				# (a light post it was knocked against does not hold it: it drives away from it)
				if (i > 0 or l.sled == null) and not walls._touch(o, at, ff, Vector2(-ff.y, ff.x), half).is_empty(): return [out, false]
		_steer(g, 1.0)
	return [out, true]


# does a box at p that points along f stand in o?
static func _boxes_meet(p: Vector2, f: Vector2, hl: float, hw: float, o: Thing) -> bool:
	var d := o.p - p
	var c := absf(f.dot(o.f)); var s := absf(f.cross(o.f))
	return absf(d.dot(f)) < hl + o.hl * c + o.hw * s and absf(d.cross(f)) < hw + o.hl * s + o.hw * c and \
		absf(d.dot(o.f)) < o.hl + hl * c + hw * s and absf(d.cross(o.f)) < o.hw + hl * s + hw * c


# does nobody come the other way while it goes round?
func _gap_in(l: Live, trail: PackedVector2Array, near: Array) -> bool:
	var secs := trail.size() / 3.0
	for o: Thing in near:
		if o.fast < 0.5: continue
		for i in range(0, trail.size(), 3):
			for k in ceili(secs * 2.0):
				if _touches(trail[i], o.p + o.v * k * 0.5, o, l.hw + 0.3): return false
	# whoever comes the other way in that time, also one that only waits at a lamp or behind another now
	for o: Thing in _near_by(l, trail.size() + 14.0 * secs):
		if o.f.dot(l.thing.f) > -0.5 or (o.p - l.thing.p).dot(l.thing.f) < 0.0 or (o.c < 0 and o.fast < 0.5): continue
		if o.p.distance_to(l.thing.p) > trail.size() + o.hl + 6.0 + maxf(o.fast, 4.0) * secs: continue
		for i in range(0, trail.size(), 4):
			if absf((trail[i] - o.p).cross(o.f)) < o.hw + l.hw + 0.3: return false
	return true


# metres free behind it
func _behind(l: Live) -> float:
	var far := 20.0
	for o: Thing in _near_by(l, 26.0):
		var d := o.p - l.thing.p
		var a := -d.dot(l.thing.f)
		if a > 0.0 and absf(d.cross(l.thing.f)) < l.hw + o.hw + 0.4: far = minf(far, a - l.hl - o.hl)
	return far


func _back_up(l: Live, dt: float) -> void:
	l.look -= dt
	if l.look <= 0.0:
		l.look = LOOK_S
		if _behind(l) < 1.5: l.rev = 0.0
	l.v = 0.0
	l.a = 0.0
	l.along -= minf(1.2 * dt, l.rev)
	l.rev -= 1.2 * dt
	l.tried = minf(l.tried, l.t + 0.3)
	l.gap = INF
	l.wait = maxf(l.wait, AROUND_S)


# ------------------------------------------------------------------ a cyclist

# one in the way of the player's car is out of it with a hop, as the people are (people.gd)
func _duck(c: int, me: Thing) -> bool:
	for o: Thing in things:
		if o.c != -2 or o.fast < 1.0: continue
		# where the two are in the next 1.3 seconds
		var way := o.v / o.fast
		var side := INF                                # (left of its way: positive)
		for k in 7:
			var d := me.p - o.p + (me.v - o.v) * 0.22 * k
			if absf(d.dot(way)) < o.hl + me.hl + 0.4 and absf(way.cross(d)) < o.hw + 1.0: side = way.cross(d); break
		if side == INF: continue
		var l := live(c)
		if l == null: return false
		if l.hop > 0.4: return true
		var q: Array = flow.place_on(l.s, l.m, l.along)
		var r := Vector2(q[1].y, -q[1].x)
		# to the side it is on already, and clear of the car
		var out := Vector2(-way.y, way.x) * (1.0 if side >= 0.0 else -1.0)
		if absf(out.dot(r)) < 0.5:                      # (it crosses the car's way: it brakes, and _keep_out sees to the rest)
			l.hop = 0.5; l.lat_to = l.lat
			return false
		var need: float = o.hw + 1.5 - absf(side)
		var to: float = signf(out.dot(r) + 1e-6) * need / maxf(0.5, absf(out.dot(r)))
		l.lat_to = clampf(l.lat + to, -4.0, 4.0)
		l.hop = 1.6
		return true
	return false


# and never in it, whatever it does
func _keep_out(l: Live) -> void:
	var me := l.thing
	for o: Thing in things:
		if o.c != -2: continue
		var d := me.p - o.p
		var x := d.dot(o.f); var y := o.f.cross(d)
		var c := absf(me.f.dot(o.f)); var s := absf(me.f.cross(o.f))
		var deep := Vector2(o.hl + me.hl * c + me.hw * s + 0.05 - absf(x), o.hw + me.hl * s + me.hw * c + 0.05 - absf(y))
		if deep.x <= 0.0 or deep.y <= 0.0: continue
		# (out of it the shortest way that leads into nothing else)
		var left := Vector2(-o.f.y, o.f.x)
		var ways := [o.f * (signf(x) * deep.x), left * (signf(y + 1e-4) * deep.y)]
		if deep.y < deep.x: ways.reverse()
		ways += [left * (signf(y + 1e-4) * (deep.y - 2.0 * (deep.y + absf(y)))), o.f * (signf(x) * (deep.x - 2.0 * (deep.x + absf(x))))]
		for w: Vector2 in ways.slice(0, 4): ways.append(w + w.normalized() * 1.5)
		var out: Vector2 = ways[0]
		var by := _near_by(l, 12.0)
		for w: Vector2 in ways:
			if not by.any(func(b): return b != o and _boxes_meet(me.p + w, me.f, me.hl, me.hw, b)): out = w; break
		var way: Vector2 = flow.place_on(l.s, l.m, l.along)[1]
		l.along += out.dot(way)
		l.lat += out.dot(Vector2(way.y, -way.x))
		l.lat_to = l.lat
		l.hop = maxf(l.hop, 1.0)
		_lay(l)


# ------------------------------------------------------------------ run into

# The cars of the traffic within `reach` of g (Godot's ground), as things to run into, each where it is `span` seconds before this frame
# ends: drive.gd takes them through that time step by step.
func sleds_near(g: Vector2, reach: float, span: float) -> Array:
	if flow == null: return []
	var now: float = CLOCK.now()
	var p := Vector2(g.x, -g.y)
	var out := []
	for o: Thing in _seen.values() + on.values().map(func(l): return l.thing):
		if (o.p + o.v * (now - o.t)).distance_squared_to(p) > (reach + o.hl) * (reach + o.hl): continue
		var c: int = o.c
		if flow.car_state[c] <= 0 or o.hw < 0.5: continue
		var k: Sled = sleds.get(c)
		if k == null:
			k = Sled.new()
			k.c = c
			var model: String = flow.MODELS[flow._kind(c)]
			k.k = Kinds.of(_as(model))
			k.half = Vector2(o.hl, o.hw)
			k.turn_i = float(k.k["mass"]) * (4.0 * o.hl * o.hl + 4.0 * o.hw * o.hw) / 12.0
			k.solid = Walls.Solid.new()
			k.solid.kind = Walls.BOX
			k.solid.hi = float(k.k["high"])
			k.solid.body = k
			sleds[c] = k
		if not k.hit_it:
			var at := o.p; var f := o.f
			if not on.has(c):
				var q: Array = flow.place_at(c, now)
				at = q[0] - q[1] * float(q[2]) * span; f = q[1]
				k.v = Vector2(f.x, -f.y) * float(q[2])
			else: k.v = Vector2(o.v.x, -o.v.y)
			k.p = Vector2(at.x, -at.y)
			k.yaw = atan2(-f.x, f.y)
			k.w = 0.0
			k.was = Vector3(k.p.x, k.p.y, k.yaw)
			k.box()
		out.append(k)
	for c in sleds.keys():
		if not sleds[c].hit_it and not sleds[c] in out: sleds.erase(c)
	return out


# after the driven car's steps: those it ran into slide
func struck(all: Array) -> void:
	for k: Sled in all:
		if not k.hit_it or (on.has(k.c) and on[k.c].sled == k and not on[k.c].stuck): continue
		var l := live(k.c)
		if l == null: k.hit_it = false; continue
		hits += 1
		l.sled = k
		l.halt = false
		l.stuck = false
		l.rev = 0.0
		l.lat_to = 0.0
		l.rest = 0.0


func _stay(l: Live, dt: float, now: float) -> void:
	l.t = now
	l.v = 0.0
	l.look -= dt
	if l.look > 0.0: return
	l.look = 0.5
	if _hidden(l): off(l.c)


func _slide(l: Live, dt: float, now: float) -> void:
	var k := l.sled
	if not k.stepped:
		# (well away from the driven car, whose steps would else take it along)
		k.part = 1.0
		var n := maxi(1, ceili(dt * 120.0))
		var by := sleds_near(k.p, 6.0 + k.v.length() * dt, dt) if k.v.length() > 0.3 else []
		by.erase(k)
		var boxes := by.map(func(b): return b.solid)
		for i in n:
			for b: Sled in by:
				if not b.hit_it: b.step(dt / n); b.box()
			slide_step(k, dt / n, boxes)
		struck(by)
	k.stepped = false
	l.t = now
	l.v = 0.0
	l.a = -1.0
	l.still = 0.0
	l.rest = l.rest + dt if k.v.length() < 0.06 and absf(k.w) < 0.05 else 0.0
	if l.rest < 0.3: return
	# at rest: where that is beside its lane
	var p := Vector2(k.p.x, -k.p.y)
	var f := Vector2(-sin(k.yaw), cos(k.yaw))
	var from := l.along
	var least := INF
	var q: Array
	for i in 121:
		var at := from + (i - 40) * 0.5
		q = flow.place_on(l.s, l.m, at)
		var d: float = q[0].distance_squared_to(p)
		if d < least: least = d; l.along = at
	q = flow.place_on(l.s, l.m, l.along)
	l.along += (p - q[0]).dot(q[1])
	q = flow.place_on(l.s, l.m, l.along)
	var r := Vector2(q[1].y, -q[1].x)
	l.lat = (p - q[0]).dot(r)
	l.yaw = atan2(f.dot(r), f.dot(q[1]))
	k.hit_it = false
	l.sled = null
	l.dazed = DAZED
	# (turned across the road, or off it: its driver waits there)
	if absf(l.yaw) > 1.1 or absf(l.lat) > 3.5 or (flow.place_on(l.s, l.m, l.along)[0] + r * l.lat).distance_to(p) > 0.1:
		l.stuck = true
		l.sled = k                     # (it keeps its place)
		k.v = Vector2.ZERO; k.w = 0.0


# one step of a car that slides, and what it slides into: walls, and the others
func slide_step(k: Sled, dt: float, others := []) -> void:
	k.step(dt)
	if walls != null and k.hit_it:
		if k.solids_at.distance_to(k.p) > 2.0:
			k.solids_at = k.p
			k.solids = walls.near(k.p, k.half.x + 4.0)
		walls.meet(k, k.solids, k.half, 1.5)
		if not others.is_empty(): walls.meet(k, others.filter(func(o): return o != k.solid), k.half, 1.5)
	k.box()


# ------------------------------------------------------------------ waved down

# the car stops for the player (drive.gd), or drives on after all
func hail(c: int, yes := true) -> bool:
	var l: Live = live(c) if yes else on.get(c)
	if l: l.halt = yes
	return l != null


func stopped(c: int) -> bool:
	return on.has(c) and on[c].v < 0.05


# nothing of the traffic within `room` metres of g (Godot's ground)?
func free_at(g: Vector2, room: float) -> bool:
	if flow == null: return true
	var p := Vector2(g.x, -g.y)
	for c in flow.in_pool:
		if flow.car_state[c] > 0 and (flow.place(c)[0] as Vector2).distance_to(p) < room + flow.HALF[flow._kind(c)]: return false
	return true


# The cars out on the road near g that can be taken: [car, its middle (Godot's ground), which way it points, m/s, model]
func cars_by(g: Vector2, reach: float) -> Array:
	if flow == null: return []                     # (the town's streets are still being laid out)
	var p := Vector2(g.x, -g.y)
	var out := []
	for c in flow.in_pool:
		if flow.in_pool[c] > reach + 45.0 or flow.car_state[c] <= 0: continue
		var q: Array = flow.place(c)
		if (q[0] as Vector2).distance_squared_to(p) > reach * reach: continue
		var model: String = flow.MODELS[flow._kind(c)]
		if not Kinds.drives(model): continue
		if on.has(c) and (on[c].sled != null or on[c].dazed > 0.0) and q[2] > 0.3: continue
		out.append([c, Vector2(q[0].x, -q[0].y), atan2(-q[1].x, q[1].y), q[2], model])
	return out

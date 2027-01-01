# People on the pavements: smooth figures (blender/people_kit.py: two builds, three levels
# of detail, skinned on the GPU by life_people.gdshader from baked bone matrices) walking
# the kerb lines on the lots' side, chatting in groups, waiting at corners, looking in
# windows, going in and out of the shops whose real tenants' signs hang over the doors.
#
# A pool near the camera; each figure is written to its build's and distance's MultiMesh,
# one transform a frame. How many are out follows the demand of the streets round the
# camera (the game's own demand score, per lot) and the market (life.set_market). Which
# clip each plays (walk, phone, umbrella in the rain, idle, talk) is decided in the shader
# from its seed and state. Work per frame scales with the pool, never the city.
extends Node3D

const MAX_PEOPLE := 600
const WALKERS := 0.3            # the share of the crowd out (owner, 2026-12-16: "way too much", 70% fewer)
const CELL := 80.0

var paths: Array = []               # [PackedVector2Array points, PackedFloat32Array cumulative, side, demand, closed]
var cells: Dictionary = {}          # Vector2i -> [path ids]

var n := 0
var p_path := PackedInt32Array()
var p_seg := PackedInt32Array()
var p_s := PackedFloat32Array()     # metres along the path
var p_dir := PackedFloat32Array()   # +1 / -1
var p_v := PackedFloat32Array()
var p_off := PackedFloat32Array()   # metres in from the kerb
var p_custom: Array = []            # Color: shirt rgb, a = seed (+2 standing)
# what each one is doing: WALK; SHOP (standing at a window); GROUP (one of 2-3 chatting,
# placed round their group's first member: slots 10k..10k+2); CROSS (waiting at a corner
# to cross); ENTER (turning into a shop door and going in); LEAVE (coming out of one)
enum { WALK, SHOP, GROUP, CROSS, ENTER, LEAVE, SIT, WAIT, XING, STAND }   # STAND: alone, stopped on the pavement (often on the phone)
# XING: over the road on the crossing, from p_x0 to p_x1, while the walk sign is on
# SIT: on one of the streets' benches (streets.gd), facing the street; WAIT: at a bus stop
var seats: Array = []               # [path id, s, off, payload pos]: two places a bench
var seat_owner := PackedInt32Array()
var stops: Array = []               # [path id, s, off, payload pos]: bus shelters
var p_seat := PackedInt32Array()    # the seat a sitter has, or -1
var p_x0 := PackedVector2Array()    # a crossing's start and end (payload frame)
var p_x1 := PackedVector2Array()
var p_mode := PackedInt32Array()
var p_t := PackedFloat32Array()     # seconds left in this mode (SHOP, CROSS, GROUP)
var p_goal := PackedFloat32Array()  # a door's s on the path this walker is going into, or -1
var p_depth := PackedFloat32Array() # how far in from the kerb that door is
var p_bucket := PackedInt32Array() # which outfit's mesh a person wears (by the district round them)
var p_at := PackedVector2Array()    # where each one stood last frame (payload frame): groups gather round it
var p_dodge := PackedFloat32Array() # metres stepped aside (+ along the kerb's normal) round a tree, a post, a bench
var avoid := true
const AVOID_M := 80.0                # people step round things only this near the eye (past it no one can tell)
var pgrid := {}                     # 2 m cell -> the people standing there last frame
var obs := {}                       # 4 m cell -> [Vector3(x, y, r)]: the street furniture people keep off (set_obstacles)
const OBS_CELL := 4.0
# each kind's footprint as a circle (metres): tree pits and trunks, posts and poles, boxes, benches
const OBS_R := {"treepit": 1.0, "hydrant": 0.3, "hydrant_aged": 0.3, "lamp": 0.25, "lamp_tall": 0.25, "post": 0.2, "signal": 0.3,
	"namepost": 0.15, "sign": 0.15, "noparking": 0.15, "oneway": 0.15, "meter": 0.15, "mailbox": 0.4,
	"firealarm": 0.2, "standpipe": 0.25, "newsboxes": 0.6, "wirebin": 0.35, "can": 0.35, "planter": 0.65,
	"bikerack": 0.6, "bench": 0.5, "subway": 1.6, "bollard": 0.15, "cone": 0.25, "barrier": 0.6, "fountain": 2.5}

# the crowd's figures (blender/people_kit.py): [build][lod] MultiMeshInstance3D, a buffer and
# a count each; build 0 masc, 1 fem; lod 0 near (subdivided twice), 1 mid, 2 far
var crowd: Array = []
var by_sex: Array = [[], []]        # bucket indices of each build
var bucket_name: Array = []         # each bucket's "build|outfit"
var bufs: Array = []
var cnt: Array = []
var pend: Array = []                # this frame's figures before their level of detail is chosen
var eye := Vector3.ZERO             # the camera (life.gd), for each figure's level of detail
var clear_r := 0.0                   # --life-clear: nobody placed within this of the eye
const LOD_M := [22.0, 70.0]
var buf := PackedFloat32Array()
var centre := Vector2.ZERO
var radius := 220.0
var live := 0
var active := true
var rng := RandomNumberGenerator.new()
var busy := 1.0                     # the market (life.set_market): share of people at work
var placed_at := Vector2.INF        # where the pool was last dealt out

# THE PLAYER'S CAR (DRIVING.md, drive.gd). Whoever a car comes at leaps aside, stands a moment, and walks back to the pavement;
# a driver whose car is taken gets out and walks off.
const Thing := preload("res://flow_live.gd").Thing
const WARN_S := 1.15                # seconds before a car would be there that they see it coming
const LEAP_S := 0.5
const DRIVERS := 590                # the pool's last ten are the drivers: nobody else uses them
const WIDE_M := 110.0               # the crowd's circle round somebody driving, and how far ahead its middle is
const WIDE_ON := 55.0
var dangers: Array = []             # the cars to keep clear of: [flow_live.gd Thing], drive.gd sets it
var blocks: Array = []              # and the player's car, standing or not, to walk round
var walls = null                    # car_walls.gd
var leaps := {}                     # person -> Leap
var broken := {}                    # the groups that jumped apart, by their first member
var legs := {}                      # person -> the places he walks to after the one he is on his way to (XING)
var extras: Array = []              # the drivers out of their cars
var ahead := Vector3.ZERO           # the middle of that circle
var wide := false                   # somebody drives: the circle is wider, and nobody turns up in front of their eyes
var _thin := false
var _walked := false
var leapt := 0                      # (checks)
var spent := 0                      # microseconds this frame (checks)
var spawned := 0


class Leap:
	var from := Vector2.ZERO
	var to := Vector2.ZERO
	var t := 0.0
	var way := Vector2.RIGHT        # he faces this way
	var look := Vector2.RIGHT       # and turns this way once he stands
	var exit := false               # a driver getting out: he comes into sight
	var takes := LEAP_S
	var stay := 1.3                 # seconds he stands there

# the tint each person's clothes lean to: a real wardrobe's colours (charcoal, navy, black,
# grey, camel, olive, burgundy, cream, white, brown, a few brighter)
const SHIRTS := [
	Color(0.12, 0.12, 0.13), Color(0.1, 0.13, 0.25), Color(0.05, 0.05, 0.06), Color(0.42, 0.42, 0.43),
	Color(0.62, 0.5, 0.34), Color(0.32, 0.34, 0.22), Color(0.4, 0.1, 0.13), Color(0.85, 0.82, 0.72),
	Color(0.92, 0.92, 0.9), Color(0.35, 0.24, 0.16), Color(0.2, 0.35, 0.55), Color(0.55, 0.25, 0.2),
	# and the less common: mustard, teal, olive, rust, dusty pink, sky blue, cream, forest, plum
	Color(0.7, 0.55, 0.15), Color(0.1, 0.38, 0.4), Color(0.4, 0.42, 0.18), Color(0.6, 0.3, 0.12),
	Color(0.75, 0.5, 0.52), Color(0.45, 0.6, 0.78), Color(0.9, 0.86, 0.74), Color(0.12, 0.28, 0.18), Color(0.35, 0.18, 0.35)]


func build(P: Dictionary) -> void:
	rng.seed = int(P["source"].get("seed", 1)) + 17
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--life-seed="):
			rng.seed = int(a.get_slice("=", 1)) + 17   # (beauty.sh: the same crowd every take)
		elif a.begins_with("--life-clear="):
			clear_r = float(a.get_slice("=", 1))       # nobody placed this close to the eye
	# lot centroids and demand on a 50 m grid: which side of a kerb the lots are, and how busy
	var cents := {}
	for p in P["parcels"]:
		var r: Array = p["ring"]
		var c := Vector2.ZERO
		for q in r: c += Vector2(q[0], q[1])
		c /= max(1, r.size())
		var key := Vector2i(floori(c.x / 50.0), floori(c.y / 50.0))
		if not cents.has(key):
			cents[key] = []
		cents[key].append([c, float(p.get("demand", 50)), str(p.get("cls", "")) in ["office", "mixed", "hotel"]])
	# the roads' centre lines on a 50 m grid: a kerb's people walk on the side away from them
	var roads := {}
	for key2 in ["centerline0", "centerline1"]:
		for l in P["lines"].get(key2, []):
			for j in l.size() - 1:
				var a2 := Vector2(l[j][0], l[j][1]); var b2 := Vector2(l[j + 1][0], l[j + 1][1])
				var nseg := maxi(1, int(a2.distance_to(b2) / 20.0))
				for u in nseg + 1:
					var q2 := a2.lerp(b2, float(u) / nseg)
					var k2 := Vector2i(floori(q2.x / 50.0), floori(q2.y / 50.0))
					if not roads.has(k2):
						roads[k2] = []
					roads[k2].append([a2, b2])
	for line in P["lines"].get("curb", []):
		if line.size() < 2:
			continue
		var pts := PackedVector2Array()
		for q in line:
			pts.append(Vector2(q[0], q[1]))
		var cum := PackedFloat32Array([0.0])
		for i in pts.size() - 1:
			cum.append(cum[i] + pts[i].distance_to(pts[i + 1]))
		var L := cum[cum.size() - 1]
		if L < 10.0:
			continue
		var mid_i := pts.size() / 2 - 1 if pts.size() > 2 else 0
		var a := pts[mid_i]; var b := pts[mid_i + 1]
		var m := (a + b) * 0.5
		var t := (b - a).normalized()
		var nrm := Vector2(-t.y, t.x)
		var best = null
		var bd := INF
		var ck := Vector2i(floori(m.x / 50.0), floori(m.y / 50.0))
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for cd in cents.get(ck + Vector2i(dx, dy), []):
					var d: float = (cd[0] - m).length_squared()
					if d < bd:
						bd = d; best = cd
		var side := 1.0
		var dem := 0.4
		if best != null:
			side = 1.0 if (best[0] - m).dot(nrm) > 0.0 else -1.0
			dem = clampf(best[1] / 100.0, 0.1, 1.0)
		# the road decides when there is one near: the footway is the kerb's other side (the
		# nearest lot can be across the street, beside a park or a square)
		var vote := 0.0
		for u in 5:
			var fu := (float(u) + 0.5) / 5.0
			var su := cum[cum.size() - 1] * fu
			var gi := clampi(cum.bsearch(su) - 1, 0, pts.size() - 2)
			var tu := (pts[gi + 1] - pts[gi]).normalized()
			var nu := Vector2(-tu.y, tu.x)
			var mu := pts[gi].lerp(pts[gi + 1], clampf((su - cum[gi]) / maxf(0.001, cum[gi + 1] - cum[gi]), 0.0, 1.0))
			var kk := Vector2i(floori(mu.x / 50.0), floori(mu.y / 50.0))
			var rd := INF; var rq := Vector2.ZERO
			for dx in [-1, 0, 1]:
				for dy in [-1, 0, 1]:
					for sg in roads.get(kk + Vector2i(dx, dy), []):
						var ab2: Vector2 = sg[1] - sg[0]
						var tt := clampf((mu - sg[0]).dot(ab2) / maxf(1e-6, ab2.length_squared()), 0.0, 1.0)
						var qq: Vector2 = sg[0] + ab2 * tt
						var dd := mu.distance_squared_to(qq)
						if dd < rd:
							rd = dd; rq = qq
			if rd < 40.0 * 40.0:
				vote += -1.0 if (rq - mu).dot(nu) > 0.0 else 1.0
		if vote != 0.0:
			side = signf(vote)
		var closed := pts[0].distance_to(pts[pts.size() - 1]) < 0.5
		# corners: where the kerb turns (a junction's crossing): people wait there
		var corners := PackedFloat32Array()
		for v in range(1, pts.size() - 1):
			var d0 := (pts[v] - pts[v - 1]).normalized(); var d1 := (pts[v + 1] - pts[v]).normalized()
			if d0.dot(d1) < 0.6:
				corners.append(cum[v])
		var id := paths.size()
		paths.append([pts, cum, side, dem, closed, corners, [], best != null and best.size() > 2 and bool(best[2]), [], []])
		for i in pts.size():
			var key := Vector2i(floori(pts[i].x / CELL), floori(pts[i].y / CELL))
			if not cells.has(key):
				cells[key] = []
			if cells[key].is_empty() or cells[key][-1] != id:
				cells[key].append(id)
	if paths.is_empty():
		return
	if not _load_crowd("res://life/people.bin"):
		return
	n = MAX_PEOPLE
	for arr in [p_path, p_seg]:
		arr.resize(n)
	for arr in [p_s, p_dir, p_v, p_off, p_t, p_goal, p_depth]:
		arr.resize(n)
	p_custom.resize(n)
	p_mode.resize(n)
	p_seat.resize(n)
	p_seat.fill(-1)
	p_x0.resize(n)
	p_x1.resize(n)
	p_at.resize(n)
	p_dodge.resize(n)
	p_bucket.resize(n)
	for i in n:
		_spawn(i)


static func _load_mesh(path: String) -> Mesh:
	if not ResourceLoader.exists(path):
		return null
	var scene = load(path)
	if scene == null:
		return null
	var root: Node = scene.instantiate()
	var out: Mesh = null
	for c in root.find_children("*", "MeshInstance3D", true, false):
		out = (c as MeshInstance3D).mesh
		break
	root.free()
	return out


func _pick_path() -> int:
	var k0 := Vector2i(floori((centre.x - radius) / CELL), floori((centre.y - radius) / CELL))
	var k1 := Vector2i(floori((centre.x + radius) / CELL), floori((centre.y + radius) / CELL))
	var lists := []
	for x in range(k0.x, k1.x + 1):
		for y in range(k0.y, k1.y + 1):
			var l = cells.get(Vector2i(x, y))
			if l != null:
				lists.append(l)
	var id := 0
	for attempt in 6:
		if lists.is_empty():
			id = rng.randi() % paths.size()
		else:
			var l: Array = lists[rng.randi() % lists.size()]
			id = l[rng.randi() % l.size()]
		# busier streets keep more of the people sent to them
		if rng.randf() < float(paths[id][3]):
			break
	return id


# (`_thin`: somebody drives, or has just left the car: nobody turns up in view, and never in a car that stands there)
func _spawn(i: int) -> void:
	spawned += 1
	leaps.erase(i)
	legs.erase(i)
	if i >= DRIVERS:
		extras.erase(i)                  # (gone for good)
		p_at[i] = Vector2(1e6, 1e6)
		return
	p_dodge[i] = 0.0
	var slot := i % 10
	if p_seat[i] >= 0:
		seat_owner[p_seat[i]] = -1
		p_seat[i] = -1
	# group members are placed with their group's first member (slot 0)
	if slot == 0 and broken.has(i) and (i + 1 >= live or _unseen(p_at[i + 1])) and (i + 2 >= live or _unseen(p_at[i + 2])):
		# (one that broke up is one again)
		broken.erase(i)
		for j in [i + 1, i + 2]:
			leaps.erase(j); legs.erase(j)
			p_mode[j] = GROUP
			_standing(j, true)
	if (slot == 1 or slot == 2) and not broken.has(i - slot):
		p_mode[i] = GROUP
		_dress(i, true)
		return
	var id := _pick_path()
	var path: Array = paths[id]
	var cum: PackedFloat32Array = path[1]
	var L := cum[cum.size() - 1]
	# somewhere on this kerb inside the camera's circle (a kerb round a block runs far past it)
	p_s[i] = rng.randf() * L
	for attempt in (24 if _thin else 8):
		var q0: Vector2 = _pos_at(path, p_s[i])
		if q0.distance_squared_to(centre) < radius * radius * (0.98 if _thin else 0.8) and (clear_r <= 0.0 or Vector2(eye.x, -eye.z).distance_to(q0) > clear_r) \
				and _may_turn_up(q0, 1.5):
			break
		if attempt % 8 == 7 and _thin:       # (another street, then)
			id = _pick_path()
			path = paths[id]
			cum = path[1]
			L = cum[cum.size() - 1]
		p_s[i] = rng.randf() * L
	p_path[i] = id
	var s0 := p_s[i]
	p_dir[i] = 1.0 if rng.randf() < 0.5 else -1.0
	p_v[i] = rng.randf_range(1.1, 1.55)
	p_off[i] = rng.randf_range(0.9, 1.9)
	p_goal[i] = -1.0
	p_mode[i] = WALK
	var doors: Array = path[6]
	var corners: PackedFloat32Array = path[5]
	if slot == 0 and not broken.has(i):
		# a group of two or three, chatting on the pavement
		p_mode[i] = GROUP
		p_t[i] = rng.randf_range(25.0, 90.0)
		p_off[i] = rng.randf_range(1.6, 2.6)
	elif slot == 3 and not corners.is_empty() and rng.randf() < 0.35:
		p_mode[i] = CROSS
		p_s[i] = corners[rng.randi() % corners.size()] + rng.randf_range(-2.5, 2.5)
		p_off[i] = rng.randf_range(0.45, 1.0)
		p_t[i] = rng.randf_range(2.0, 6.0)          # at least this long; then till the walk sign
	elif slot == 5 and rng.randf() < 0.6 and _sit(i):
		_dress(i, true)
		_sitting(i)
		return
	elif slot == 6 and rng.randf() < 0.6 and _wait_at_stop(i):
		_dress(i, true)
		return
	elif slot == 4 and not doors.is_empty():
		var d: Array = doors[rng.randi() % doors.size()]
		p_mode[i] = SHOP
		p_s[i] = d[0] + rng.randf_range(-1.5, 1.5)
		p_off[i] = d[1] - 0.7
		p_t[i] = rng.randf_range(8.0, 40.0)
	elif not doors.is_empty() and rng.randf() < 0.45:
		# out of a shop door onto the pavement (people appear where people do)
		var d: Array = doors[rng.randi() % doors.size()]
		p_mode[i] = LEAVE
		p_s[i] = d[0]
		p_depth[i] = rng.randf_range(0.9, 1.9)
		p_off[i] = d[1] + 0.4
	if p_mode[i] == WALK and slot >= 7 and rng.randf() < 0.3:
		_stand(i, rng.randf_range(10.0, 60.0))
	if p_mode[i] == WALK and not doors.is_empty() and rng.randf() < 0.35:
		# going into a shop further along
		var d: Array = doors[rng.randi() % doors.size()]
		p_goal[i] = d[0]
		p_depth[i] = d[1]
		p_dir[i] = 1.0 if d[0] > p_s[i] else -1.0
	if (_thin or not blocks.is_empty()) and p_s[i] != s0 and not _may_turn_up(_pos_at(path, clampf(p_s[i], 0.0, L), p_off[i]), 0.5, p_mode[i] == LEAVE):
		# (not at that door or corner now: he walks where there is room)
		p_mode[i] = WALK
		p_s[i] = s0
		p_off[i] = clampf(p_off[i], 0.9, 1.9)
	p_s[i] = clampf(p_s[i], 0.0, L)
	p_seg[i] = maxi(0, cum.bsearch(p_s[i]) - 1)
	_dress(i, p_mode[i] != WALK and p_mode[i] != ENTER and p_mode[i] != LEAVE)


func _may_turn_up(q: Vector2, more: float, in_view := false) -> bool:
	return (in_view or not _thin or _unseen(q)) and (blocks.is_empty() or _in_block(q, more) == null)


# stopped alone on the pavement for t seconds (a call, a message, waiting for someone), facing
# the street or along it; the shader gives about two in five standing a phone
func _stand(i: int, t: float) -> void:
	p_mode[i] = STAND
	p_t[i] = t
	p_off[i] = clampf(p_off[i] + rng.randf_range(-0.4, 0.6), 0.6, 2.8)
	p_depth[i] = float(rng.randi() % 3)      # 0 the kerb, 1 along, 2 back along
	p_goal[i] = -1.0


func _sit(i: int) -> bool:
	var k := _place_near(seats, seat_owner)
	if k < 0:
		return false
	var st: Array = seats[k]
	seat_owner[k] = i
	p_seat[i] = k
	if st[0] >= 0:
		p_path[i] = st[0]
		p_s[i] = st[1]
		p_off[i] = maxf(0.9, st[2] - 0.8)
	p_mode[i] = SIT
	p_t[i] = rng.randf_range(40.0, 180.0)
	p_dir[i] = 1.0 if rng.randf() < 0.5 else -1.0
	p_v[i] = rng.randf_range(1.0, 1.4)
	p_goal[i] = -1.0
	var cum: PackedFloat32Array = paths[p_path[i]][1]
	p_s[i] = clampf(p_s[i], 0.0, cum[cum.size() - 1])
	p_seg[i] = maxi(0, cum.bsearch(p_s[i]) - 1)
	return true


func _wait_at_stop(i: int) -> bool:
	var k := _place_near(stops, PackedInt32Array())
	if k < 0:
		return false
	var st: Array = stops[k]
	p_path[i] = st[0]
	p_s[i] = st[1] + rng.randf_range(-3.5, 3.5)
	p_off[i] = maxf(0.4, st[2] + rng.randf_range(-0.9, 0.6))
	p_mode[i] = WAIT
	p_t[i] = rng.randf_range(20.0, 100.0)
	p_dir[i] = 1.0 if rng.randf() < 0.5 else -1.0
	p_v[i] = rng.randf_range(1.1, 1.5)
	p_goal[i] = -1.0
	var cum: PackedFloat32Array = paths[st[0]][1]
	p_s[i] = clampf(p_s[i], 0.0, cum[cum.size() - 1])
	p_seg[i] = maxi(0, cum.bsearch(p_s[i]) - 1)
	return true


# the walk sign for people going the way dir points: streets.gd's signal_state, the same 60 s
# cycle as the lamps (group by the heading; walk in the first 20 s of that group's green)
static func _walk_on(dir: Vector2) -> bool:
	var hd := atan2(dir.y, dir.x)
	var g := 1.0 if fposmod(hd + PI * 0.25, PI) >= PI * 0.5 else 0.0
	return fposmod(preload("res://city_clock.gd").now() - g * 30.0, 60.0) < 20.0


# over the road from here, the way dir points, to the nearest other kerb straight across
var held_back := false               # the last _start_crossing found a car in the way
func _start_crossing(i: int, here: Vector2, dir: Vector2, from_path: int) -> bool:
	var k := 5.0
	while k < 34.0:
		var q := here + dir * k
		var near := _nearest_path(q)
		if not near.is_empty() and near[0] != from_path and near[2] < 1.0:
			# nobody steps off in front of a car: where each will be is known (flow.gd), so the
			# whole way over is looked at first
			var lf := get_parent()
			held_back = lf != null and "flow" in lf and lf.flow != null and not lf.flow.clear_to_cross(here, q + dir, p_v[i])
			if held_back:
				return false
			p_x0[i] = here
			p_x1[i] = q + dir * 1.0
			p_t[i] = 0.0
			p_mode[i] = XING
			_standing(i, false)
			return true
		k += 1.5
	return false


func _sitting(i: int) -> void:
	var c: Color = p_custom[i]
	c.a = fmod(c.a, 1.0) + 8.0
	p_custom[i] = c


func _pos_at(path: Array, s: float, off := 0.0) -> Vector2:
	var pts: PackedVector2Array = path[0]
	var cum: PackedFloat32Array = path[1]
	var g := clampi(cum.bsearch(s) - 1, 0, pts.size() - 2)
	var t := (pts[g + 1] - pts[g]).normalized()
	return pts[g].lerp(pts[g + 1], clampf((s - cum[g]) / maxf(0.001, cum[g + 1] - cum[g]), 0.0, 1.0)) + Vector2(-t.y, t.x) * float(path[2]) * off


func _dress(i: int, standing: bool) -> void:
	var c: Color = SHIRTS[rng.randi() % SHIRTS.size()]
	# a little variety round each shirt colour
	c = c.lerp(Color(rng.randf(), rng.randf(), rng.randf()), 0.12)
	var seed := rng.randf()
	c.a = seed + (2.0 if standing else 0.0) + (2.0 if p_mode[i] == GROUP else 0.0)
	# on business blocks the shader dresses more people in trousers (life_people.gdshader: office)
	if p_path.size() > i and p_path[i] < paths.size() and bool(paths[p_path[i]][7]):
		c.r = -maxf(c.r, 0.002)
	p_custom[i] = c
	p_bucket[i] = _pick_bucket(seed, i)
	# the pace the shader's walk cycle is timed to (life_people.gdshader: pace)
	p_v[i] = 1.1 + 0.45 * fmod(seed * 7.0, 1.0)


func _standing(i: int, yes: bool) -> void:
	var c: Color = p_custom[i]
	c.a = fmod(c.a, 1.0) + (2.0 if yes else 0.0) + (2.0 if yes and p_mode[i] == GROUP else 0.0)
	p_custom[i] = c


# shop doors (payload frame) from signs.gd: each filed on the kerb path in front of it,
# with how far in from the kerb it is
# Each door's place on the walks depends only on where the door is (the walks are fixed at build), so only the
# doors that changed are worked out (PC benchmark 2026-12-17: walking every door again took ~285 ms each month on
# the Great City, when a few signs had changed).
var door_cache: Dictionary = {}   # door point -> [path, distance along it, distance off it] (path -1: none near)


func change_doors(off: Array, on: Array) -> void:
	for q in off:
		var r: Array = door_cache[q] if door_cache.has(q) else _door_on(q)
		door_cache.erase(q)
		if r[0] >= 0:
			paths[r[0]][6].erase([r[1], r[2]])
	for q in on:
		var r: Array = door_cache[q] if door_cache.has(q) else _door_on(q)
		door_cache[q] = r
		if r[0] >= 0:
			paths[r[0]][6].append([r[1], r[2]])


# The kerbs' pieces by the 40 m cells they pass through: a door is put on the nearest within 9 m, and asking every path within
# 240 m for it, piece by piece, took most of the time a town's signs took. (Laid out once, with the first doors.)
const DOOR_M := 9.0
const PIECE_M := 40.0
var _pieces := {}                    # Vector2i -> [Vector2i(path, piece)]

func _lay_pieces() -> void:
	for id in paths.size():
		var pts: PackedVector2Array = paths[id][0]
		for g in pts.size() - 1:
			var lo := pts[g].min(pts[g + 1]); var hi := pts[g].max(pts[g + 1])
			for x in range(floori(lo.x / PIECE_M), floori(hi.x / PIECE_M) + 1):
				for y in range(floori(lo.y / PIECE_M), floori(hi.y / PIECE_M) + 1):
					var k := Vector2i(x, y)
					if not _pieces.has(k): _pieces[k] = []
					_pieces[k].append(Vector2i(id, g))


func _door_on(door: Vector2) -> Array:
	if _pieces.is_empty(): _lay_pieces()
	var best := -1; var bd := DOOR_M; var bs := 0.0; var bg := -1
	var key := Vector2i(floori(door.x / CELL), floori(door.y / CELL))
	for x in range(floori((door.x - DOOR_M) / PIECE_M), floori((door.x + DOOR_M) / PIECE_M) + 1):
		for y in range(floori((door.y - DOOR_M) / PIECE_M), floori((door.y + DOOR_M) / PIECE_M) + 1):
			for c: Vector2i in _pieces.get(Vector2i(x, y), []):
				var pts: PackedVector2Array = paths[c.x][0]
				var a := pts[c.y]; var ab := pts[c.y + 1] - a
				var t := clampf((door - a).dot(ab) / maxf(1e-6, ab.length_squared()), 0.0, 1.0)
				var d := door.distance_to(a + ab * t)
				if d > bd or (d == bd and (best < 0 or not _comes_first(key, c, best, bg))): continue
				if c.x != best and _place_of(key, c.x) < 0: continue     # (a path with no corner within a cell of the door)
				bd = d; best = c.x; bg = c.y
				bs = paths[c.x][1][c.y] + ab.length() * t
	if best >= 0 and bd > 1.5:
		return [best, bs, bd - 0.3]
	return [-1, 0.0, 0.0]


# Two pieces as near: the path that comes first in the cells round the door, and the first piece of it.
func _comes_first(key: Vector2i, c: Vector2i, best: int, bg: int) -> bool:
	return c.y < bg if c.x == best else _place_of(key, c.x) >= 0 and _place_of(key, c.x) < _place_of(key, best)


func _place_of(key: Vector2i, id: int) -> int:
	var at := 0
	for dx in [-1, 0, 1]:
		for dy in [-1, 0, 1]:
			var l: Array = cells.get(key + Vector2i(dx, dy), [])
			var i := l.find(id)
			if i >= 0: return at + i
			at += l.size()
	return -1


# the streets' benches and bus shelters (streets.gd xf: kind -> cell -> [[Transform3D, col]]),
# each filed on the kerb path beside it: people sit on the benches (two to a bench, facing the
# street) and wait at the stops
# the bus stops, which come once the cars are laid out (flow.gd): [the middle of each, the way to the kerb, its kind]
func add_stops(items: Array) -> void:
	for it in items:
		var q: Vector2 = it[0]
		var near := _nearest_path(q)
		if not near.is_empty() and near[2] <= 8.0:
			stops.append([near[0], near[1], near[2], q, it[1]])
		for k in ([-1.4, 0.0, 1.4] if it[2] == "shelter" else [0.0]):
			var c: Vector2 = q + Vector2(-it[1].y, it[1].x) * k
			var key := Vector2i(floori(c.x / OBS_CELL), floori(c.y / OBS_CELL))
			if not obs.has(key):
				obs[key] = []
			obs[key].append(Vector3(c.x, c.y, 0.8 if it[2] == "shelter" else 0.15))


# the street furniture as circles people keep off (streets.gd's placements): a walker steps
# round what stands in the way ahead; anyone left inside one is set at its edge
func set_obstacles(st) -> void:
	obs = {}
	avoid = OS.get_environment("LIFE_NOOBS") == ""   # (the check's control: nobody steps round anything)
	var nn := 0
	if st.has_method("footway_obstacles"):
		# streets' own list: [centre, radius] for its furniture, the lamps and the shed posts
		for o in st.footway_obstacles():
			var c: Vector2 = o[0]
			var key := Vector2i(floori(c.x / OBS_CELL), floori(c.y / OBS_CELL))
			if not obs.has(key):
				obs[key] = []
			obs[key].append(Vector3(c.x, c.y, float(o[1])))
			nn += 1
		st._obstacles = []   # read once, here
		print("LIFE people keep off %d pieces of street furniture (streets' list)" % nn)
		return
	var xf: Dictionary = st.xf
	for kind in xf:
		var r: float = OBS_R.get(kind, 0.35 if String(kind).begins_with("tree_") else -1.0)
		if r <= 0.0:
			continue
		for k in xf[kind]:
			for it in xf[kind][k]:
				var tr: Transform3D = it[0]
				var q := Vector2(tr.origin.x, -tr.origin.z)
				var pts := [q]
				if kind == "bench" or kind == "barrier" or kind == "newsboxes":
					# long things: a circle at each end too
					var ax := Vector2(tr.basis.x.x, -tr.basis.x.z).normalized()
					pts = [q - ax * 0.6, q, q + ax * 0.6]
				for c in pts:
					var key := Vector2i(floori(c.x / OBS_CELL), floori(c.y / OBS_CELL))
					if not obs.has(key):
						obs[key] = []
					obs[key].append(Vector3(c.x, c.y, r if kind != "bench" else 0.45))
					nn += 1
	print("LIFE people keep off %d pieces of street furniture" % nn)


# the obstacle nearest to overlapping p (a body ~0.3 m across): [centre, r] or [] if clear
func _obstacle_at(p: Vector2, pad: float, who := -1, group := -1) -> Array:
	var key := Vector2i(floori(p.x / OBS_CELL), floori(p.y / OBS_CELL))
	var best := []
	var bd := 0.0
	if eye.y < 3.0:
		# (and the eye at street level: the walker is somebody too)
		var e2 := Vector2(eye.x, -eye.z)
		var over_e: float = 1.0 + pad - e2.distance_to(p)
		if over_e > bd:
			bd = over_e
			best = [e2, 1.0]
	if who >= 0:
		# (and the other people, where they stood last frame)
		var k2 := Vector2i(floori(p.x / 2.0), floori(p.y / 2.0))
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for j in pgrid.get(k2 + Vector2i(dx, dy), []):
					if j == who or (group >= 0 and j - j % 10 == group) or p_mode[j] == SIT:
						continue
					var over: float = 0.25 + pad - p_at[j].distance_to(p)
					if over > bd:
						bd = over
						best = [p_at[j], 0.25]
	for dx in [-1, 0, 1]:
		for dy in [-1, 0, 1]:
			for o in obs.get(key + Vector2i(dx, dy), []):
				var c := Vector2(o.x, o.y)
				var over: float = o.z + pad - c.distance_to(p)
				if over > bd:
					bd = over
					best = [c, o.z]
	return best


# someone (not i) standing within reach of q last frame, as an obstacle [centre, r]
func _person_at(i: int, q: Vector2) -> Array:
	var key := Vector2i(floori(q.x / 2.0), floori(q.y / 2.0))
	for dx in [-1, 0, 1]:
		for dy in [-1, 0, 1]:
			for j in pgrid.get(key + Vector2i(dx, dy), []):
				if j != i and p_at[j].distance_to(q) < 0.65:
					return [p_at[j], 0.3]
	return []


# p moved out of anything it stands inside (twice: out of one may be into the next); on a kerb
# (base, a point on the kerb line, nrm in from it) never out past the kerb into the road: round
# the building side instead
func _clear_of(p: Vector2, base := Vector2.INF, nrm := Vector2.ZERO, who := -1, group := -1) -> Vector2:
	for k in 4:      # (out of one circle may be into the next: a tree pit is four)
		var o := _obstacle_at(p, 0.28, who, group)
		if o.is_empty():
			break
		var c: Vector2 = o[0]
		var away := p - c
		if away.length() < 0.01:
			away = nrm if nrm != Vector2.ZERO else Vector2(1, 0)
		var q := c + away.normalized() * (float(o[1]) + 0.3)
		if base != Vector2.INF and (q - base).dot(nrm) < 0.35:
			q = p + nrm * ((c - base).dot(nrm) + float(o[1]) + 0.3 - (p - base).dot(nrm))
		p = q
	return p


func set_seats(xf: Dictionary) -> void:
	seats = []
	stops = []
	for kind in ["bench", "shelter", "busstop"]:
		var cellsd: Dictionary = xf.get(kind, {})
		for k in cellsd:
			for it in cellsd[k]:
				var tr: Transform3D = it[0]
				var q := Vector2(tr.origin.x, -tr.origin.z)
				# the bench's length (the kit's x) and the way it faces (+90 degrees: the street)
				var yaw := atan2(-tr.basis.x.z, tr.basis.x.x)
				var along := Vector2(cos(yaw), sin(yaw))
				var facing := Vector2(cos(yaw + PI * 0.5), sin(yaw + PI * 0.5))
				var near := _nearest_path(q)
				if near.is_empty() or near[2] > 8.0:
					near = [-1, 0.0, 0.0]          # in a park or square: no kerb to walk off along
				if kind == "bench":
					for ds in [-0.42, 0.42]:
						seats.append([near[0], near[1] + ds, near[2], q + along * ds - facing * 0.1, facing])
				elif near[0] >= 0:
					stops.append([near[0], near[1], near[2], q, facing])
	seat_owner.resize(seats.size())
	seat_owner.fill(-1)
	print("LIFE seats %d, stops %d (shelters %d)" % [seats.size(), stops.size(), xf.get("shelter", {}).size()])



func _nearest_path(q: Vector2) -> Array:
	var best := -1; var bd := 9.0; var bs := 0.0
	var key := Vector2i(floori(q.x / CELL), floori(q.y / CELL))
	# (a kerb's points can be a block apart: look two cells round)
	var seen := {}
	for dx in range(-2, 3):
		for dy in range(-2, 3):
			for id in cells.get(key + Vector2i(dx, dy), []):
				if seen.has(id):
					continue
				seen[id] = true
				var pts2: PackedVector2Array = paths[id][0]
				var cum: PackedFloat32Array = paths[id][1]
				var g := 0
				while g < pts2.size() - 1:
					var a := pts2[g]; var ab := pts2[g + 1] - a
					# (what lies nearer along the kerb than a is too far by cannot be the nearest: a shore has thousands)
					var skip := a.distance_to(q) - bd
					if skip > cum[g + 1] - cum[g]:
						g = maxi(g + 1, cum.bsearch(cum[g] + skip) - 1)
						continue
					var t := clampf((q - a).dot(ab) / maxf(1e-6, ab.length_squared()), 0.0, 1.0)
					var d := q.distance_to(a + ab * t)
					if d < bd:
						bd = d; best = id; bs = cum[g] + ab.length() * t
					g += 1
	return [] if best < 0 else [best, bs, bd]


# a free place within the camera's circle from list (seats or stops), or -1
func _place_near(list: Array, owners: PackedInt32Array) -> int:
	if list.is_empty():
		return -1
	for attempt in 10:
		var k := rng.randi() % list.size()
		var q: Vector2 = list[k][3]
		if q.distance_squared_to(centre) < radius * radius * 0.6 and (owners.is_empty() or owners[k] < 0) and _may_turn_up(q, 1.0):
			return k
	return -1


var dealt := 0                      # how many of the pool stand round the present spot (set_view)
func set_view(focus_xz: Vector3, cam_h: float) -> void:
	# at walking height the pool gathers round the walker
	radius = maxf(clampf(cam_h * 1.5 + 40.0, 45.0, 320.0), WIDE_M if wide else 0.0)
	centre = Vector2(focus_xz.x, -focus_xz.z)
	var on := cam_h < 420.0
	if not wide: dangers = []
	if on != active:
		active = on
		visible = on
	if not on:
		return                           # (too high to see anyone: dealt out on the way down)
	# how many are out: the busiest lots near the camera, and the market
	var dem := _demand_near(centre)
	live = mini(n, int(n * clampf(0.25 + 0.75 * dem, 0.2, 1.0) * clampf(busy, 0.5, 1.2)))
	# at street level the circle is small: no more than about one walker to every 10 m2 of it
	# (a busy Manhattan footway's density at its peak, spread over street and pavement alike),
	# or the whole pool packs round the walker like a crowd leaving a stadium
	live = mini(live, maxi(60, int(0.1 * radius * radius)))
	live = maxi(10, int(live * WALKERS))
	# Keep four per former batch of ten. The even remainder leaves at least
	# two people in a chatting group when a partial batch is visible.
	live = (live - live % 10) * 4 / 10
	# (while somebody drives, and until all is as it was after, those too many go one by one, each while nobody looks)
	if wide and not _thin:
		_thin = true
		while dealt > live:                     # (those out of it already stay out)
			dealt -= 1
			if p_seat[dealt] >= 0: seat_owner[p_seat[dealt]] = -1; p_seat[dealt] = -1
	if _thin:
		if dealt > live:
			# (the last two of a group go together)
			var k := dealt - 1
			if k % 10 == 1 and p_mode[k] == GROUP: k -= 1
			if _unseen(p_at[k]) and _unseen(p_at[dealt - 1]):
				for j in range(k, dealt):
					if p_seat[j] >= 0: seat_owner[p_seat[j]] = -1; p_seat[j] = -1
				dealt = k
			live = dealt
		elif not wide: _thin = false
	# a jump (a fly-to, the first frame): everyone is dealt out again round the new spot. Only those who are
	# out: the pool holds many more, and placing them all took 22 to 28 ms, over and over in a pan
	# (while somebody drives, those left behind are dealt out again one by one, out of sight: _step)
	if _thin and placed_at.distance_to(centre) < WIDE_M * 1.5: placed_at = centre
	if placed_at == Vector2.INF or centre.distance_to(placed_at) > radius * 0.8:
		placed_at = centre
		dealt = 0
		seat_owner.fill(-1)
		p_seat.fill(-1)
		for i in leaps.keys(): if i < DRIVERS: leaps.erase(i)       # (a driver getting out stays)
		for i in legs.keys(): if i < DRIVERS: legs.erase(i)
		broken.clear()
	var at_once := 4 if _thin else n
	while dealt < live and at_once > 0:
		# (nobody joins a group in view)
		if _thin and dealt % 10 in [1, 2] and p_mode[dealt - dealt % 10] == GROUP and not _unseen(p_at[dealt - dealt % 10]): break
		_spawn(dealt)
		dealt += 1
		at_once -= 1
	live = mini(live, dealt)


func _demand_near(p: Vector2) -> float:
	var l = cells.get(Vector2i(floori(p.x / CELL), floori(p.y / CELL)))
	if l == null or l.is_empty():
		return 0.4
	var s := 0.0
	for id in l:
		s += float(paths[id][3])
	return s / l.size()


const LongFrames := preload("res://long_frames.gd")
const Layers := preload("res://layers.gd")
const PhotoLook := preload("res://photo_look.gd")

func _process(delta: float) -> void:
	var t := Time.get_ticks_usec()
	_frame_work(delta)
	LongFrames.add("people", t)


func _frame_work(delta: float) -> void:
	if n == 0 or not active:
		return
	var t0 := Time.get_ticks_usec()
	_step(delta)
	spent = Time.get_ticks_usec() - t0
	var lf := get_parent()
	if lf and lf.prof:
		lf.prof_us[1] += spent


func _step(delta: float) -> void:
	delta = minf(delta, 0.1)
	var r2 := radius * radius
	var respawns := 0
	for b in cnt.size():
		cnt[b] = [0, 0, 0]
	# where everybody stood last frame (2 m cells): a walker steps round people too
	pgrid = {}
	for j: int in (live if extras.is_empty() else range(live) + extras):
		var q := p_at[j]
		var key := Vector2i(floori(q.x / 2.0), floori(q.y / 2.0))
		if not pgrid.has(key):
			pgrid[key] = []
		pgrid[key].append(j)
	_walked = false
	if not dangers.is_empty(): _look_out()
	var who = live if extras.is_empty() else range(live) + extras
	for i: int in who:
		if leaps.has(i):
			_leap(i, leaps[i], delta)
			continue
		var mode := p_mode[i]
		var slot := i % 10
		if mode == GROUP and slot != 0:
			# stand round the group's first member, facing in
			_place_member(i, i - slot, slot, delta)
			continue
		if mode == SIT:
			# on the bench: its seat and the way it faces; then up and off along the kerb (a
			# bench in a park: away out of the picture)
			var st: Array = seats[p_seat[i]]
			p_t[i] -= delta
			if p_t[i] <= 0.0:
				seat_owner[p_seat[i]] = -1
				p_seat[i] = -1
				if st[0] < 0:
					respawns += 1
					_spawn(i)
					continue
				p_mode[i] = WALK
				p_goal[i] = -1.0
				_standing(i, false)
			else:
				p_at[i] = st[3]
				_write(i, st[3], st[4])
				continue
			mode = WALK
		if mode == XING:
			var x0 := p_x0[i]; var x1 := p_x1[i]
			var dd := x1 - x0
			p_t[i] += p_v[i] * delta / maxf(0.5, dd.length())
			if p_t[i] < 1.0:
				var q := x0.lerp(x1, p_t[i])
				if not blocks.is_empty() and _in_block(q + dd.normalized() * 0.5, 0.25) and blocks.any(func(o): return _cuts(o, q, x1)):
					# (a car stands in the way since he set off)
					var to: Vector2 = legs[i][-1] if legs.has(i) else x1
					if not _walked:
						_walked = true
						var way := [] if _in_block(to, 0.3) else _round_cars(p_at[i], to)
						if way.is_empty(): _walk_back(i, p_at[i])
						else: _go_by(i, way)
						if leaps.has(i): continue
						q = p_at[i].move_toward(p_x1[i], p_v[i] * delta)
					else: q = p_at[i]; p_t[i] -= p_v[i] * delta / maxf(0.5, dd.length())
				p_at[i] = q
				_write(i, q, dd.normalized(), false, _ground(q))
				continue
			# over: on along the far kerb
			if legs.has(i):
				p_x0[i] = x1
				p_x1[i] = legs[i].pop_front()
				p_t[i] = 0.0
				if legs[i].is_empty(): legs.erase(i)
				p_at[i] = x1
				_write(i, x1, (p_x1[i] - x1).normalized(), false, _ground(x1))
				continue
			var near := _nearest_path(x1)
			if near.is_empty():
				respawns += 1
				_spawn(i)
				continue
			p_path[i] = near[0]
			p_s[i] = near[1]
			p_off[i] = clampf(near[2], 0.9, 1.6)
			p_mode[i] = WALK
			var cm: PackedFloat32Array = paths[near[0]][1]
			p_seg[i] = maxi(0, cm.bsearch(p_s[i]) - 1)
			mode = WALK
		var path: Array = paths[p_path[i]]
		var pts: PackedVector2Array = path[0]
		var cum: PackedFloat32Array = path[1]
		var L := cum[cum.size() - 1]
		var s := p_s[i]
		var moving := false
		match mode:
			WALK:
				s += p_dir[i] * p_v[i] * delta
				moving = true
				if p_goal[i] >= 0.0 and absf(s - p_goal[i]) < 0.35:
					p_mode[i] = ENTER
					s = p_goal[i]
				elif p_goal[i] < 0.0 and slot >= 7 and rng.randf() < delta * 0.006:
					# a walker stops for a moment (a message, a call), then goes on
					_stand(i, rng.randf_range(5.0, 25.0))
					_standing(i, true)
			CROSS:
				# waiting at the kerb for the walk sign (streets.gd's signals: the walk phase of the
				# traffic going the way they cross is its first 20 s of green)
				p_t[i] -= delta
				if p_t[i] <= 0.0:
					var g := p_seg[i]
					var tt := (pts[g + 1] - pts[g]).normalized()
					var nn := Vector2(-tt.y, tt.x) * float(path[2])
					var here := pts[g] + tt * (s - cum[g]) + nn * p_off[i]
					if _walk_on(-nn):
						# (a car coming: he looks again each second)
						if floorf(p_t[i]) == floorf(p_t[i] + delta):
							continue
						if _start_crossing(i, here, -nn, p_path[i]) or held_back:
							continue
						p_mode[i] = WALK
						_standing(i, false)
					elif p_t[i] < -70.0:
						p_mode[i] = WALK
						_standing(i, false)
			SHOP, GROUP, WAIT, STAND:
				p_t[i] -= delta
				if p_t[i] <= 0.0:
					if mode == GROUP and not broken.has(i):
						_spawn(i)
						_spawn(i + 1)
						_spawn(i + 2)
						continue
					p_mode[i] = WALK
					p_goal[i] = -1.0
					_standing(i, false)
			ENTER:
				p_off[i] += p_v[i] * delta
				moving = true
				if p_off[i] > p_depth[i] + 0.6:
					respawns += 1
					_spawn(i)
					continue
			LEAVE:
				p_off[i] -= p_v[i] * delta
				moving = true
				if p_off[i] <= p_depth[i]:
					p_mode[i] = WALK
		if s > L or s < 0.0:
			if path[4]:
				s = fposmod(s, L)
				p_seg[i] = maxi(0, cum.bsearch(s) - 1)
			else:
				p_dir[i] = -p_dir[i]
				s = clampf(s, 0.0, L)
		p_s[i] = s
		var g := p_seg[i]
		while g < pts.size() - 2 and s > cum[g + 1]:
			g += 1
		while g > 0 and s < cum[g]:
			g -= 1
		p_seg[i] = g
		var a := pts[g]; var b := pts[g + 1]
		var seg := maxf(0.001, cum[g + 1] - cum[g])
		var t := (b - a) / seg
		var nrm := Vector2(-t.y, t.x) * float(path[2])
		var p := a + t * (s - cum[g]) + nrm * p_off[i]
		if not blocks.is_empty():
			# a car stands on the pavement: he goes round it, or not in at that door, nor out of it
			if p_mode[i] == ENTER or p_mode[i] == LEAVE:
				if _in_block(p + nrm * (0.5 if p_mode[i] == ENTER else -0.5), 0.3):
					if walls != null and not walls.room(Vector2(p.x, -p.y), 0.1): _spawn(i); continue      # (still indoors)
					p_mode[i] = WALK
					p_goal[i] = -1.0
					p_off[i] = clampf(p_off[i], 0.9, 1.9)
			elif p_mode[i] == WALK and (_in_block(p + t * p_dir[i] * 1.2, 0.45) or _in_block(p, 0.3)):
				p = p_at[i]
				p_s[i] = s - p_dir[i] * p_v[i] * delta
				if not _walked:
					_walked = true
					_past_it(i, t * p_dir[i])
					if leaps.has(i): continue
				_write(i, p, t * p_dir[i], false, _ground(p))
				continue
		if avoid and not obs.is_empty() and (p - Vector2(eye.x, -eye.z)).length_squared() < AVOID_M * AVOID_M:
			# round what stands ahead: step aside, to whichever side of it is nearer, and back
			var want := 0.0
			if p_mode[i] == WALK:
				var o := _obstacle_at(p + nrm * p_dodge[i] + t * p_dir[i] * 1.6, 0.35)
				if o.is_empty():
					o = _person_at(i, p + nrm * p_dodge[i] + t * p_dir[i] * 1.2)
				if not o.is_empty():
					var lat: float = (o[0] - p).dot(nrm)
					var need: float = float(o[1]) + 0.4
					want = lat - need if lat > 0.0 else lat + need
					if p_off[i] + want < 0.4:
						want = lat + need          # (no room on the kerb side: by the buildings)
			p_dodge[i] = move_toward(p_dodge[i], want, delta * 1.3)
			p = _clear_of(p + nrm * p_dodge[i], a + t * (s - cum[g]), nrm, i, i - i % 10 if p_mode[i] == GROUP else -1)
		if (p - centre).length_squared() > r2 and respawns < (2 if _thin else 8) and (not _thin or _unseen(p)):
			respawns += 1
			_spawn(i)
			if slot == 0 and p_mode[i + 1] == GROUP:
				_spawn(i + 1); _spawn(i + 2)
			continue
		var d := t * p_dir[i]
		match p_mode[i]:
			ENTER: d = nrm
			LEAVE: d = -nrm if p_off[i] > p_depth[i] + 0.8 else (t * p_dir[i] - nrm).normalized()
			SHOP: d = nrm
			STAND: d = -nrm if p_depth[i] < 0.5 else (t if p_depth[i] < 1.5 else -t)
			CROSS: d = -nrm
			WAIT: d = -nrm
			GROUP: d = -t
		p = _on_foot(i, p, delta)
		p_at[i] = p
		_write(i, p, d)
	_flush()
	var box := AABB(Vector3(centre.x - radius - 20.0, -2.0, -centre.y - radius - 20.0), Vector3(2.0 * radius + 40.0, 6.0, 2.0 * radius + 40.0))
	for b in crowd.size():
		for l in 3:
			var mi: MultiMeshInstance3D = crowd[b][l]
			# A zero count still hides the previous frame's instances.
			if cnt[b][l] > 0:
				mi.multimesh.buffer = bufs[b][l]
			mi.multimesh.visible_instance_count = cnt[b][l]
			mi.custom_aabb = box


# a group member: on a little circle with the group's first member, facing its middle
# A step aside or a way back that puts him somewhere else at once is walked, not hopped. (One put down afresh is further off.)
func _on_foot(i: int, to: Vector2, delta: float) -> Vector2:
	return to if p_at[i].distance_squared_to(to) > 9.0 else p_at[i].move_toward(to, (p_v[i] + 1.6) * delta)


func _place_member(i: int, lead: int, slot: int, delta: float) -> void:
	var c: Vector2 = p_at[lead]
	var path: Array = paths[p_path[lead]]
	var pts: PackedVector2Array = path[0]
	var g := p_seg[lead]
	var t := (pts[g + 1] - pts[g]).normalized()
	var nrm := Vector2(-t.y, t.x) * float(path[2])
	var size := 3 if fmod(float(p_custom[lead].a), 1.0) < 0.5 else 2
	if slot == 2 and size == 2:
		# a pair this time: the third is not there
		p_at[i] = Vector2(1e6, 1e6)
		return
	# the first member stands at angle 0 on the circle; the others round it
	var mid := c - t * 0.55
	var ang := TAU * float(slot) / size
	var pos := mid + (t * cos(ang) + nrm * sin(ang)) * 0.55
	if avoid and not obs.is_empty() and (pos - Vector2(eye.x, -eye.z)).length_squared() < AVOID_M * AVOID_M:
		# off the furniture and out of anyone else's way (not their own group's: it stands round)
		pos = _clear_of(pos, Vector2.INF, nrm, i, lead)
	pos = _on_foot(i, pos, delta)
	p_at[i] = pos
	_write(i, pos, (mid - pos).normalized())


func _write(i: int, p: Vector2, d: Vector2, hidden := false, up := 0.15, shown := 1.0) -> void:
	if hidden:
		return
	pend.append([eye.distance_squared_to(Vector3(p.x, 1.0, -p.y)), i, p, d, up, shown])


# ------------------------------------------------------------------ out of the way of a car

# may somebody turn up at q without being seen to? (well off, or behind the eye)
func _unseen(q: Vector2) -> bool:
	var g := Vector3(q.x, 1.0, -q.y)
	if g.distance_squared_to(eye) > 75.0 * 75.0: return true
	var cam := get_viewport().get_camera_3d()
	return cam == null or not (cam.is_position_in_frustum(g) or cam.is_position_in_frustum(g + Vector3.UP) or cam.is_position_in_frustum(g - Vector3.UP))


# where q is for car o `t` seconds on: [metres ahead of its middle, metres to its left]
static func _from_car(o: Thing, q: Vector2, t: float) -> Vector2:
	var turn := o.w * t
	var v := o.v.rotated(turn * 0.5) * t
	var d := q - o.p - v
	var f := o.f.rotated(turn)
	return Vector2(d.dot(f), f.cross(d))


# seconds until car o is at q, `room` metres round it counted in; INF: it goes by
static func comes_at(o: Thing, q: Vector2, room: float) -> float:
	for k in 6:
		var t := k * WARN_S / 5.0
		var e := _from_car(o, q, t)
		if absf(e.x) < o.hl + room + o.fast * 0.12 and absf(e.y) < o.hw + room: return t
		if o.fast < 1.0: break
	return INF


# who has to jump?
func _look_out() -> void:
	for o: Thing in dangers:
		if o.fast < 0.4: continue
		var far := o.hl + 4.0 + o.fast * WARN_S
		for i: int in (live if extras.is_empty() else range(live) + extras):
			var q := p_at[i]
			if q.distance_squared_to(o.p) > far * far: continue
			if leaps.has(i):
				# (in the air, or standing: again only if it still comes at him)
				if leaps[i].t < leaps[i].takes or comes_at(o, q, 0.2) > 0.6: continue
			elif comes_at(o, q, 0.7) == INF: continue
			if p_mode[i] == GROUP:
				# (the others too, and each goes his own way after)
				var lead := i - i % 10
				broken[lead] = true
				for j in [lead, lead + 1, lead + 2]:
					if j != i and j < live and p_mode[j] == GROUP and p_at[j].x < 1e5: _jump(j, o)
			_jump(i, o)


# i leaps out of the way of o: to the side he is on if there is room, else whichever way is free
func _jump(i: int, o: Thing) -> void:
	var q := p_at[i]
	var t := minf(comes_at(o, q, 0.7), WARN_S)
	var side := signf(_from_car(o, q, t).y + 1e-4)
	var way := o.v.normalized() if o.fast > 0.5 else o.f
	var left := Vector2(-way.y, way.x)
	var best := Vector2.INF
	for w: Array in [[side, 0.0], [side, 0.5], [side, -0.5], [-side, 0.0], [-side, 0.5], [side, 1.6], [-side, -0.5], [0.0, 1.0], [0.0, -1.0]]:
		var d: Vector2 = (left * w[0] + way * w[1]).normalized()
		for far: float in [1.2, 1.7, 2.3, 3.0, 3.8]:
			var to := q + d * far
			if comes_at(o, to, 0.55) < INF or leaps.values().any(func(b): return b.to.distance_squared_to(to) < 0.5): continue
			if walls == null or (walls.room(Vector2(to.x, -to.y), 0.3) and walls.open(Vector2(q.x, -q.y), Vector2(to.x, -to.y))): best = to
			break
		if best != Vector2.INF: break
	if best == Vector2.INF: best = q + left * side * 1.2      # (nowhere: _leap keeps him out of it)
	if p_seat[i] >= 0:
		seat_owner[p_seat[i]] = -1
		p_seat[i] = -1
	var l := Leap.new()
	l.from = q
	l.to = best
	l.takes = clampf(best.distance_to(q) / 5.5, LEAP_S, 0.8)
	l.way = (best - q).normalized()
	l.look = (o.p - best).normalized()
	l.stay = 0.9 + 1.2 * fmod(float(p_custom[i].a) * 31.0, 1.0)
	leaps[i] = l
	leapt += 1
	p_mode[i] = STAND
	p_goal[i] = -1.0
	p_dodge[i] = 0.0
	legs.erase(i)
	_leaping(i)


# (the shader's own pose for it: life_people.gdshader)
func _leaping(i: int) -> void:
	var c: Color = p_custom[i]
	c.a = fmod(c.a, 1.0) + 16.0
	p_custom[i] = c


func _leap(i: int, l: Leap, delta: float) -> void:
	l.t += delta
	var u := clampf(l.t / l.takes, 0.0, 1.0)
	var q := l.from.lerp(l.to, 1.0 - pow(1.0 - u, 1.5))
	var g := _ground(q)
	# never inside a car, whatever it does
	for o: Thing in dangers:
		var e := _from_car(o, q, 0.0)
		if absf(e.x) >= o.hl + 0.3 or absf(e.y) >= o.hw + 0.3: continue
		var out := o.f * (signf(e.x) * (o.hl + 0.32) - e.x) if o.hl - absf(e.x) < o.hw - absf(e.y) else Vector2(-o.f.y, o.f.x) * (signf(e.y + 1e-4) * (o.hw + 0.32) - e.y)
		q += out
		l.from += out; l.to += out
	if l.t >= l.takes:
		if p_custom[i].a >= 16.0: _standing(i, true)
		l.way = l.way.slerp(l.look, 1.0 - exp(-6.0 * delta)) if l.way.dot(l.look) > -0.99 else l.way.rotated(0.1)
	p_at[i] = q
	_write(i, q, l.way, false, g + (0.0 if l.exit else 0.3 * sin(PI * u)), smoothstep(0.1, 0.9, u) if l.exit else 1.0)
	if l.t < l.takes + l.stay or _walked: return      # (one a frame looks for his way back)
	_walked = true
	leaps.erase(i)
	_walk_back(i, q)


func _ground(q: Vector2) -> float:
	return walls.height(q.x, -q.y) if walls != null and walls.streets != null else 0.15


# from wherever he stands back to the pavement, between what is in the way, and on along it
func _walk_back(i: int, q: Vector2) -> void:
	var near := _nearest_path(q)
	_standing(i, false)
	if p_v[i] < 1.0: p_v[i] = 1.3       # (one of a group has never walked)
	if p_dir[i] == 0.0: p_dir[i] = 1.0
	if near.is_empty():
		# (far from any street: he walks off over the grass, and is gone once nobody looks)
		p_x0[i] = q
		p_x1[i] = q + Vector2.RIGHT.rotated(rng.randf() * TAU) * 30.0
		p_t[i] = 0.0
		p_mode[i] = XING
		return
	var path: Array = paths[near[0]]
	var cum: PackedFloat32Array = path[1]
	var to := []
	var first := Vector2.INF
	for k in 7:
		var s := clampf(near[1] + (k + 1) / 2 * (5.0 if k % 2 == 0 else -5.0), 0.0, cum[cum.size() - 1])
		var at := _pos_at(path, s)
		var ahead := _pos_at(path, minf(s + 0.5, cum[cum.size() - 1])) - _pos_at(path, maxf(s - 0.5, 0.0))
		var inward := Vector2(-ahead.y, ahead.x).normalized() * float(path[2])
		var goal := at + inward * 1.2
		if _in_block(goal, 0.4) or (walls != null and not walls.room(Vector2(goal.x, -goal.y), 0.25)): continue
		to = _round_cars(q, goal)
		if not to.is_empty(): break
		if first == Vector2.INF and not blocks.any(func(o): return _cuts(o, q, goal)): first = goal
	if to.is_empty() and first != Vector2.INF: to = [q, first]       # (between what is parked there)
	if to.is_empty(): _hemmed_in(i, q)
	else: _go_by(i, to)


# no way out of here for now: he waits a little and looks again
func _hemmed_in(i: int, q: Vector2) -> void:
	if _thin and _unseen(q) and i < DRIVERS: _spawn(i); return
	var l := Leap.new()
	l.from = q; l.to = q
	l.t = LEAP_S; l.stay = 2.0
	l.look = Vector2.RIGHT.rotated(rng.randf() * TAU); l.way = l.look
	p_mode[i] = STAND
	leaps[i] = l
	_standing(i, true)


# A walker with a car before him goes to the first free place beyond it, round the car by whichever side is open, or else
# back the way he came. `way`: where he is going.
func _past_it(i: int, way: Vector2) -> void:
	var path: Array = paths[p_path[i]]
	var cum: PackedFloat32Array = path[1]
	var L := cum[cum.size() - 1]
	var off := clampf(p_off[i], 0.9, 1.9)
	for k in range(2, 16):
		var s := p_s[i] + p_dir[i] * k
		if path[4]: s = fposmod(s, L)
		elif s < 0.0 or s > L: break
		var goal := _pos_at(path, s, off)
		if _in_block(goal, 0.6) or (walls != null and not walls.room(Vector2(goal.x, -goal.y), 0.25)): continue
		var to := _round_cars(p_at[i], goal)
		if to.is_empty() or _far(to) > 30.0: break
		_go_by(i, to)
		return
	if _in_block(p_at[i] - way * 1.2, 0.45): _hemmed_in(i, p_at[i]); return
	p_dir[i] = -p_dir[i]
	p_goal[i] = -1.0


# on foot by way of these places, and then along the pavement there
func _go_by(i: int, way: Array) -> void:
	legs.erase(i)
	if way.size() > 2: legs[i] = way.slice(2)
	p_x0[i] = way[0]
	p_x1[i] = way[1]
	p_t[i] = 0.0
	p_mode[i] = XING


# the car of `blocks` that q is in, or within `more` metres of
func _in_block(q: Vector2, more: float) -> Thing:
	for o: Thing in blocks:
		var d := q - o.p
		if absf(d.dot(o.f)) < o.hl + more and absf(d.cross(o.f)) < o.hw + more: return o
	return null


# does the way from a to b go through o, or within `more` metres of it?
static func _cuts(o: Thing, a: Vector2, b: Vector2, more := 0.28) -> bool:
	var half := Vector2(o.hl + more, o.hw + more)
	var p := Vector2((a - o.p).dot(o.f), (a - o.p).cross(o.f)); var d := Vector2((b - o.p).dot(o.f), (b - o.p).cross(o.f)) - p
	var lo := 0.0; var hi := 1.0
	for k in 2:
		if absf(d[k]) < 1e-6:
			if absf(p[k]) >= half[k]: return false
			continue
		var u := (-half[k] - p[k]) / d[k]; var w := (half[k] - p[k]) / d[k]
		lo = maxf(lo, minf(u, w)); hi = minf(hi, maxf(u, w))
	return lo < hi


# The shortest way on foot from a to b, round the cars that stand between them, by their corners, and through no wall:
# [a, ..., b], or [] if there is none.
func _round_cars(a: Vector2, b: Vector2) -> Array:
	var cars := []
	var mid := (a + b) * 0.5
	var reach := a.distance_to(b) * 0.5 + 7.0
	for o: Thing in blocks:
		# (one that came to stand on his toes does not hold him)
		var d := a - o.p
		if o.p.distance_to(mid) < reach + o.hl and (absf(d.dot(o.f)) > o.hl + 0.05 or absf(d.cross(o.f)) > o.hw + 0.05): cars.append(o)
	if _open(cars, a, b): return [a, b]
	var at := [a, b]
	for o: Thing in cars:
		var x := o.f * (o.hl + 0.45); var y := Vector2(-o.f.y, o.f.x) * (o.hw + 0.45)
		for c: Vector2 in [o.p + x + y, o.p + x - y, o.p - x - y, o.p - x + y]:
			if (walls == null or walls.room(Vector2(c.x, -c.y), 0.2)) and not cars.any(func(p): return p != o and _cuts(p, c, c + Vector2(0.01, 0.01))): at.append(c)
	var far := []
	var from := []
	for k in at.size(): far.append(INF); from.append(-1)
	far[0] = 0.0
	var done := {}
	while true:
		var k := -1
		for j in at.size():
			if not done.has(j) and far[j] < INF and (k < 0 or far[j] < far[k]): k = j
		if k < 0: return []
		if k == 1: break
		done[k] = true
		for j in at.size():
			if done.has(j): continue
			var d: float = far[k] + at[k].distance_to(at[j])
			if d < far[j] and _open(cars, at[k], at[j]): far[j] = d; from[j] = k
	var way := [b]
	var k: int = from[1]
	while k >= 0: way.push_front(at[k]); k = from[k]
	return way


func _open(cars: Array, a: Vector2, b: Vector2) -> bool:
	for o: Thing in cars:
		# (he may stand nearer to it than he walks by)
		if _cuts(o, a, b, minf(0.28, maxf(absf((a - o.p).dot(o.f)) - o.hl, absf((a - o.p).cross(o.f)) - o.hw) - 0.01)): return false
	return walls == null or walls.open(Vector2(a.x, -a.y), Vector2(b.x, -b.y))


static func _far(way: Array) -> float:
	var l := 0.0
	for k in way.size() - 1: l += way[k].distance_to(way[k + 1])
	return l


# A driver gets out of the car at `seat` by the door at `door` (payload) and walks off. Returns who he is, or -1.
func get_out(seat: Vector2, door: Vector2, f: Vector2) -> int:
	if n == 0 or not active: return -1
	for i in range(DRIVERS, n):
		if i in extras: continue
		extras.append(i)
		p_seat[i] = -1
		p_dodge[i] = 0.0
		p_goal[i] = -1.0
		p_dir[i] = 1.0 if rng.randf() < 0.5 else -1.0
		p_path[i] = 0
		p_mode[i] = STAND
		p_at[i] = door
		_dress(i, true)
		var l := Leap.new()
		l.from = seat
		l.to = door
		l.way = (door - seat).normalized()
		l.look = l.way.rotated(0.6)
		l.exit = true
		l.stay = 0.35
		leaps[i] = l
		return i
	return -1


# those on the road or on their way over it, as the traffic sees them (flow_live.gd)
func on_road(now: float) -> Array:
	var out := []
	if not active: return out
	for i: int in (live if extras.is_empty() else range(live) + extras):
		if p_mode[i] != XING and not leaps.has(i): continue
		if leaps.has(i) and walls and walls.height(p_at[i].x, -p_at[i].y) > 0.1: continue
		var o := Thing.new()
		o.p = p_at[i]
		o.t = now
		o.off_clock = true
		if p_mode[i] == XING: o.v = (p_x1[i] - p_x0[i]).normalized() * p_v[i]
		o.fast = o.v.length()
		out.append(o)
	return out


# the frame's figures, nearest first: full detail for the nearest NEAR_MAX (and only they
# cast shadows), the middle level for the next MID_MAX within LOD_M[1], the far mesh for the rest
const NEAR_MAX := 40
const MID_MAX := 120


# THE SHADE UNDER THEIR SHOES: a soft dark patch on the ground below each of those near by. In the shade of a street nothing else holds
# somebody to the ground, and their own shadow in the sun leaves the heels out. From High up, with the photographic look.
const UNDER_M := 45.0
var _under: MultiMesh
func _make_under() -> void:
	var fade := Gradient.new()
	fade.offsets = PackedFloat32Array([0.0, 0.35, 1.0])
	fade.colors = PackedColorArray([Color(0.42, 0.42, 0.43), Color(0.60, 0.60, 0.61), Color.WHITE])
	var disc := GradientTexture2D.new()
	disc.gradient = fade
	disc.fill = GradientTexture2D.FILL_RADIAL
	disc.fill_from = Vector2(0.5, 0.5); disc.fill_to = Vector2(1.0, 0.5)
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.blend_mode = BaseMaterial3D.BLEND_MODE_MUL
	mat.disable_fog = true
	mat.albedo_texture = disc
	var quad := PlaneMesh.new()
	quad.size = Vector2(0.52, 0.82)
	quad.material = mat
	_under = MultiMesh.new()
	_under.transform_format = MultiMesh.TRANSFORM_3D
	_under.mesh = quad
	_under.instance_count = NEAR_MAX + MID_MAX
	_under.visible_instance_count = 0
	var mi := MultiMeshInstance3D.new()
	mi.multimesh = _under
	mi.layers = Layers.SMALL
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	mi.custom_aabb = AABB(Vector3(-1e5, -10.0, -1e5), Vector3(2e5, 20.0, 2e5))
	add_child(mi)


func _flush() -> void:
	pend.sort_custom(func(a, b): return a[0] < b[0])
	var shaded: bool = PhotoLook.has("tones") and not PhotoLook.lean
	if shaded and _under == null: _make_under()
	var n_under := 0
	var n_near := 0; var n_mid := 0
	for e in pend:
		var i: int = e[1]
		var p: Vector2 = e[2]
		var d: Vector2 = e[3]
		var dist := sqrt(float(e[0]))
		var l := 2
		if dist < LOD_M[0] and n_near < NEAR_MAX:
			l = 0; n_near += 1
		elif dist < LOD_M[1] and n_mid < MID_MAX:
			l = 1; n_mid += 1
		var c: Color = p_custom[i]
		var seed := fmod(c.a, 1.0)
		var b := p_bucket[i] if p_bucket[i] < crowd.size() else bucket_of(seed)
		var buf: PackedFloat32Array = bufs[b][l]
		var k: int = cnt[b][l] * 20
		cnt[b][l] += 1
		var basis := Basis(Vector3.UP, atan2(d.y, d.x) - PI * 0.5)
		buf[k + 0] = basis.x.x; buf[k + 1] = basis.y.x; buf[k + 2] = basis.z.x; buf[k + 3] = p.x
		buf[k + 4] = basis.x.y; buf[k + 5] = basis.y.y; buf[k + 6] = basis.z.y; buf[k + 7] = e[4]
		buf[k + 8] = basis.x.z; buf[k + 9] = basis.y.z; buf[k + 10] = basis.z.z; buf[k + 11] = -p.y
		buf[k + 12] = 1.0; buf[k + 13] = 1.0; buf[k + 14] = 1.0; buf[k + 15] = e[5]
		buf[k + 16] = c.r; buf[k + 17] = c.g; buf[k + 18] = c.b; buf[k + 19] = c.a
		if shaded and dist < UNDER_M and n_under < _under.instance_count and c.a < 8.0:      # (not below one who sits or leaps)
			_under.set_instance_transform(n_under, Transform3D(basis, Vector3(p.x, e[4] + 0.012, -p.y)))
			n_under += 1
	if _under != null: _under.visible_instance_count = n_under
	pend.clear()


# ------------------------------------------------------------------ the figures
# assets/life/people.bin (blender/people_kit.py): meshes with their bones and weights, and
# each build's clips as bone matrices. Six MultiMeshes: two builds x three levels of detail.
# The files _load_crowd below keeps in user:// for people.bin as it is now, for the shell to load ahead: the meshes by
# its date, and the clothes last written (their name needs a read of the whole file; a wrong guess is only not used).
static func kept() -> Array:
	var out := []
	if not DirAccess.dir_exists_absolute("user://people_cache"): return out      # (nothing kept before a first start)
	var stamp := "%d_" % FileAccess.get_modified_time("res://life/people.bin")
	var cloth := ""
	for f in DirAccess.get_files_at("user://people_cache"):
		var p := "user://people_cache/" + f
		if f.ends_with("_textures.res"):
			if cloth == "" or FileAccess.get_modified_time(p) > FileAccess.get_modified_time(cloth): cloth = p
		elif f.begins_with(stamp): out.append(p)
	if cloth != "": out.append(cloth)
	return out


func _load_crowd(path: String) -> bool:
	if not FileAccess.file_exists(path):
		return false
	var stamp := FileAccess.get_modified_time(path)
	var f := FileAccess.open(path, FileAccess.READ)
	var magic := f.get_buffer(4).get_string_from_ascii()
	if magic != "PPL2":
		return false
	var _nbones := f.get_32()
	var nclips := f.get_32()
	var starts := PackedInt32Array(); var lens := PackedInt32Array()
	var row := 0
	for c in nclips:
		f.get_buffer(f.get_32())
		var fr := f.get_32()
		starts.append(row); lens.append(fr)
		row += fr
	# the clothes', hair's and shoes' textures, one layer each (life/people_tex/<name>.png)
	var layers: Array = []
	for i in f.get_32():
		layers.append(f.get_buffer(f.get_32()).get_string_from_ascii())
	var tex_array: Texture2DArray = null
	var tstamp := stamp
	for nm in layers:
		tstamp += FileAccess.get_modified_time("res://life/people_tex/%s.png" % nm) % 100000
	var tcp := "user://people_cache/%d_textures.res" % tstamp
	if ResourceLoader.exists(tcp):
		tex_array = load(tcp)
	if tex_array == null:
		var imgs: Array[Image] = []
		for nm in layers:
			var img: Image = null
			var tp := "res://life/people_tex/%s.png" % nm
			if ResourceLoader.exists(tp):
				var tx: Texture2D = load(tp)
				img = tx.get_image() if tx else null
			if img == null:
				img = Image.create(8, 8, false, Image.FORMAT_RGBA8)
				img.fill(Color(0.5, 0.5, 0.5))
			if img.is_compressed():
				img.decompress()
			img.convert(Image.FORMAT_RGBA8)
			if img.get_width() != 1024:
				img.resize(1024, 1024)
			img.generate_mipmaps()
			imgs.append(img)
		tex_array = Texture2DArray.new()
		if not imgs.is_empty():
			tex_array.create_from_images(imgs)
		# (a headless run cannot read the layers back: it would keep an empty file that every later run loads)
		if DisplayServer.get_name() != "headless":
			DirAccess.make_dir_recursive_absolute("user://people_cache")
			ResourceSaver.save(tex_array, tcp)
	var meshes := {}
	var anims := {}
	var order: Array = []
	var count := f.get_32()
	for m in count:
		var name := f.get_buffer(f.get_32()).get_string_from_ascii()
		if name.begins_with("anim_"):
			var rows := f.get_32(); var w := f.get_32()
			var data := f.get_buffer(rows * w * 4)
			var aimg := Image.create_from_data(w / 4, rows, false, Image.FORMAT_RGBAF, data)
			anims[name.substr(5)] = ImageTexture.create_from_image(aimg)
			continue
		var nv := f.get_32(); var ni := f.get_32()
		# a cache of the built mesh (Godot's own binary format loads ~20x faster than
		# unpacking here), keyed to people.bin's date
		var cp := "user://people_cache/%d_%s.res" % [stamp, name.replace("|", "_")]
		if ResourceLoader.exists(cp):
			f.seek(f.get_position() + nv * 22 * 4 + ni * 4)
			meshes[name] = load(cp)
			var key0 := name.substr(0, name.rfind("|"))
			if not order.has(key0):
				order.append(key0)
			continue
		var fl := f.get_buffer(nv * 22 * 4).to_float32_array()
		var idx := f.get_buffer(ni * 4).to_int32_array()
		var pos := PackedVector3Array(); var nrm := PackedVector3Array()
		var uv := PackedVector2Array(); var uv2 := PackedVector2Array()
		var c0 := PackedFloat32Array(); var c1 := PackedFloat32Array(); var c2 := PackedFloat32Array()
		pos.resize(nv); nrm.resize(nv); uv.resize(nv); uv2.resize(nv); c0.resize(nv * 4); c1.resize(nv * 4); c2.resize(nv * 4)
		for v in nv:
			var o := v * 22
			pos[v] = Vector3(fl[o], fl[o + 1], fl[o + 2])
			nrm[v] = Vector3(fl[o + 3], fl[o + 4], fl[o + 5])
			uv[v] = Vector2(fl[o + 6], fl[o + 7])
			uv2[v] = Vector2(fl[o + 8], fl[o + 9])
			for q in 4:
				c0[v * 4 + q] = fl[o + 10 + q]
				c1[v * 4 + q] = fl[o + 14 + q]
				c2[v * 4 + q] = fl[o + 18 + q]
		var arr := []
		arr.resize(Mesh.ARRAY_MAX)
		arr[Mesh.ARRAY_VERTEX] = pos; arr[Mesh.ARRAY_NORMAL] = nrm
		arr[Mesh.ARRAY_TEX_UV] = uv; arr[Mesh.ARRAY_TEX_UV2] = uv2
		arr[Mesh.ARRAY_CUSTOM0] = c0; arr[Mesh.ARRAY_CUSTOM1] = c1; arr[Mesh.ARRAY_CUSTOM2] = c2
		arr[Mesh.ARRAY_INDEX] = idx
		var am := ArrayMesh.new()
		am.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr, [], {},
			(Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT) | (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT)
			| (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM2_SHIFT))
		meshes[name] = am
		DirAccess.make_dir_recursive_absolute("user://people_cache")
		ResourceSaver.save(am, cp)
		var key := name.substr(0, name.rfind("|"))
		if not order.has(key):
			order.append(key)
	# one bucket per build and outfit ("masc|male_elegantsuit01"), three levels of detail each
	crowd = []; bufs = []; cnt = []
	by_sex = [[], []]
	bucket_name = []
	var mats := {}
	for key in order:
		var kind: String = key.split("|")[0]
		var sex := 1 if kind == "fem" else 0
		if not mats.has(kind):
			var m := ShaderMaterial.new()
			m.shader = load("res://life_people.gdshader")
			m.set_shader_parameter("anim", anims[kind])
			m.set_shader_parameter("fem", sex == 1)
			m.set_shader_parameter("clip_start", starts)
			m.set_shader_parameter("clip_len", lens)
			m.set_shader_parameter("cloth", tex_array)
			# the build's six skins (people_kit.py SKINS): their first layer
			var sb := 0
			for li in layers.size():
				if str(layers[li]).begins_with("skin_" + kind + "_"):
					sb = li
					break
			m.set_shader_parameter("skin_base", sb)
			mats[kind] = m
		var row_mi := []; var row_buf := []
		for l in 3:
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			mm.use_custom_data = true
			mm.use_colors = true          # see traffic.gd: the GL renderer wants both
			mm.mesh = meshes["%s|%d" % [key, 2 - l]]
			# _flush caps these across all outfits, so no one outfit can exceed them.
			mm.instance_count = [NEAR_MAX, MID_MAX, MAX_PEOPLE][l]
			mm.visible_instance_count = 0
			var mi := MultiMeshInstance3D.new()
			mi.multimesh = mm
			mi.layers = Layers.SMALL
			mi.material_override = mats[kind]
			mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if l == 0 else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			mi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED   # moving: not in the GI's static scene (flow.gd)
			add_child(mi)
			row_mi.append(mi)
			var bb := PackedFloat32Array(); bb.resize(mm.instance_count * 20)
			row_buf.append(bb)
		by_sex[sex].append(crowd.size())
		bucket_name.append(key)
		crowd.append(row_mi); bufs.append(row_buf); cnt.append([0, 0, 0])
	return not crowd.is_empty()


# an outfit for someone near lots of this use: business blocks dress in suits and office
# wear, job sites in work clothes, everywhere else mostly casual. Weights per outfit name.
const DRESS := {
	"office": {"elegant": 0.55, "work": 0.03, "casual": 0.42},
	"other": {"elegant": 0.18, "work": 0.07, "casual": 0.75},
}


func _pick_bucket(seed: float, i: int) -> int:
	var sex := 1 if fmod(seed * 13.0, 1.0) < 0.5 else 0
	var l: Array = by_sex[sex] if not by_sex[sex].is_empty() else by_sex[1 - sex]
	if l.is_empty():
		return 0
	var office := false
	if p_path.size() > i and p_path[i] < paths.size():
		office = bool(paths[p_path[i]][7])
	var w: Dictionary = DRESS["office" if office else "other"]
	var tot := 0.0
	var ws := []
	for b in l:
		var nm: String = bucket_name[b]
		var kind := "elegant" if nm.contains("elegant") else ("work" if nm.contains("work") else "casual")
		var n_kind := 0
		for b2 in l:
			var nm2: String = bucket_name[b2]
			if ("elegant" if nm2.contains("elegant") else ("work" if nm2.contains("work") else "casual")) == kind:
				n_kind += 1
		var x: float = float(w[kind]) / n_kind
		ws.append(x); tot += x
	var r := fmod(seed * 37.0, 1.0) * tot
	for k in l.size():
		r -= ws[k]
		if r <= 0.0:
			return l[k]
	return l[l.size() - 1]


# which bucket a person is drawn from: their build, then one of its outfits (by their seed)
func bucket_of(seed: float) -> int:
	var sex := 1 if fmod(seed * 13.0, 1.0) < 0.5 else 0
	var l: Array = by_sex[sex] if not by_sex[sex].is_empty() else by_sex[1 - sex]
	return l[int(fmod(seed * 29.0, 1.0) * l.size()) % l.size()]


# for the people check (life.gd, LIFE_PCHECK): [standing inside street furniture, walker pairs
# closer than 0.4 m, people counted]; not those on a bench, nor a group's members round their lead
func check() -> Array:
	var inside := 0
	var close := 0
	var cnt_n := 0
	for i in live:
		if p_mode[i] == SIT:
			continue
		if (p_at[i] - Vector2(eye.x, -eye.z)).length() > AVOID_M:
			continue
		cnt_n += 1
		if not _obstacle_at(p_at[i], 0.15).is_empty():
			inside += 1
		var q := p_at[i]
		var key := Vector2i(floori(q.x / 2.0), floori(q.y / 2.0))
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for j in pgrid.get(key + Vector2i(dx, dy), []):
					if j > i and p_mode[j] != SIT and not (p_mode[i] == GROUP and p_mode[j] == GROUP and j - j % 10 == i - i % 10) and p_at[j].distance_to(q) < 0.4:
						close += 1
	return [inside, close, cnt_n]


# what the people within AVOID_M of the eye are doing (the check's summary)
func stats() -> Dictionary:
	var out := {"walk toward": 0, "walk away": 0, "walk across": 0}
	var names := ["walk", "shop", "group", "cross", "enter", "leave", "sit", "wait", "xing", "stand"]
	var e2 := Vector2(eye.x, -eye.z)
	for i in live:
		var q := p_at[i]
		if q.distance_to(e2) > AVOID_M:
			continue
		if p_mode[i] == WALK:
			var path: Array = paths[p_path[i]]
			var pts: PackedVector2Array = path[0]
			var g := p_seg[i]
			var d := (pts[g + 1] - pts[g]).normalized() * p_dir[i]
			var c := d.dot((e2 - q).normalized())
			var k := "walk toward" if c > 0.5 else ("walk away" if c < -0.5 else "walk across")
			out[k] += 1
		else:
			var k2: String = names[p_mode[i]]
			out[k2] = out.get(k2, 0) + 1
	return out

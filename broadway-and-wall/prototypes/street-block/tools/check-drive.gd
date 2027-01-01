extends SceneTree

# Driving (drive.gd, car_body.gd, car_walls.gd, drive_camera.gd; DRIVING.md):
#   car     each kind stops from 50 km/h, turns and pulls away near its real figures, and no two feel the same
#   walls   nothing is driven through at top speed, whatever the angle; no kerb throws a car up; a parked car gives way to none
#   frames  the same keys give the same path at 30, 60, 97 and 240 frames a second
#   eye     looking straight up never flips, and no wall stands between the eye and the car
#   town    in a real town: the car picked is the one driven, it is never there twice, and getting out is always onto free ground
#   odd     nobody at the wheel, keys pressed too soon, the town built again, a building going up round the car, a month on a building site
#   random  ten minutes of driving at random: no stuck car, none through a wall, no error
#   traffic the town's cars brake for the player, go round what he leaves on the road, are shoved and drive on, and are the clock's again after
#   take    one in the traffic stops, its driver gets out and walks off, and it is the one that is driven: same model, color and place, never there twice
#   people  whoever a car comes at is out of its way, and nobody is ever inside it
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-drive.gd" -- [/absolute/payload.json] [parts=car,walls,...] [minutes=10] [seed=1]
const Body := preload("res://car_body.gd")
const Kinds := preload("res://car_kinds.gd")
const Walls := preload("res://car_walls.gd")
const STEP := 1.0 / 240.0

var failures := 0
var s                     # shell.gd, with a town
var errors := Errors.new()

# script errors anywhere in the code under test count as failures
class Errors extends Logger:
	var n := 0
	var first := ""
	func _log_error(_function: String, file: String, line: int, code: String, rationale: String, _editor: bool, _type: int, traces: Array[ScriptBacktrace]) -> void:
		for t in traces:
			# (also where one of ours called what broke: the controller is read in city.gd)
			var ours := range(t.get_frame_count()).any(func(i): return "pad_" in t.get_frame_function(i) or "walk_" in t.get_frame_function(i))
			if t.get_frame_count() == 0: continue
			var f := t.get_frame_file(0).get_file()
			if ours or f.begins_with("flow") or f.begins_with("people") or f.begins_with("drive") or f.begins_with("car_") or f.begins_with("hero") or f.begins_with("walk_") or f.begins_with("check-drive"):
				n += 1
				if first == "": first = "%s:%d %s %s" % [f, t.get_frame_line(0), code, rationale]

func expect(ok: bool, label: String) -> void:
	if ok: return
	failures += 1
	if failures < 25: print("FAIL ", label)

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	OS.add_logger(errors)
	var arg := {"parts": "car,walls,frames,eye,town,odd,pad,random,traffic,jam,take,types,people", "minutes": "10", "seed": "1"}
	var payload: String = (get_script() as Script).resource_path.get_base_dir().path_join("../assets/payload-natural.json")
	for a in OS.get_cmdline_user_args():
		if a.ends_with(".json"): payload = a
		else: arg[a.get_slice("=", 0)] = a.get_slice("=", 1)
	seed(int(arg.seed))
	var parts: PackedStringArray = arg.parts.split(",")
	if "car" in parts: part_car()
	if "walls" in parts: part_walls()
	if "frames" in parts or "eye" in parts or "town" in parts or "random" in parts or "odd" in parts or "pad" in parts or "where" in parts or "traffic" in parts or "jam" in parts or "take" in parts or "types" in parts or "people" in parts:
		await start_town(payload)
		if "where" in parts:                       # for tools/steps/drive.mjs
			for e in s.world.streets.cars_near(Vector2.ZERO, 1e5).slice(0, 8):
				print("WHERE CAR=%.2f,%.2f,%.2f  %s" % [e[4].origin.x, -e[4].origin.z, atan2(e[4].basis.x.x, e[4].basis.x.z), e[0]])
			var waits := {}                        # where cars stand at the lamps, and for how many seconds of a minute
			begin_traffic()
			s.set_walking(true, {"at": Vector2.ZERO, "yaw": 0.0})
			live_go(0.5)
			for i in 60:
				CLOCK.t += 1.0
				for c in s.life.flow.in_pool:
					var q: Array = s.life.flow.place(c)
					if s.life.flow.car_state[c] <= 0 or q[2] > 0.05: continue
					var spot := "%.1f,%.1f,%.2f" % [snappedf(q[0].x, 0.5), snappedf(q[0].y, 0.5), atan2(q[1].y, q[1].x)]
					waits[spot] = waits.get(spot, 0) + 1
			var most := waits.keys()
			most.sort_custom(func(a, b): return waits[a] > waits[b])
			print("WHERE TAKE='%s'" % ";".join(most.slice(0, 6)))
		if "town" in parts: part_town()
		if "frames" in parts: part_frames()
		if "eye" in parts: part_eye()
		if "odd" in parts: await part_odd(payload)
		if "pad" in parts: part_pad()
		if "random" in parts: part_random(float(arg.minutes))
		if "traffic" in parts: part_traffic(float(arg.minutes))
		if "jam" in parts: part_jam()
		if "take" in parts: await part_take(payload)
		if "types" in parts: part_types()
		if "people" in parts: part_people()
	expect(errors.n == 0, "%d script errors, the first: %s" % [errors.n, errors.first])
	print("DRIVE ok" if failures == 0 else "DRIVE: %d failures" % failures)
	if s != null:                        # (a card still has all that was asked of it while no picture was drawn: it closes after a few)
		RenderingServer.render_loop_enabled = true
		for i in 3: await process_frame
	quit(1 if failures > 0 else 0)

func near_to(x: float, real: float, share: float) -> bool: return absf(x - real) <= real * share

# ------------------------------------------------------------------ the car by itself

func part_car() -> void:
	var feel := {}
	for m in Kinds.KINDS:
		var k: Dictionary = Kinds.of(m)
		var c := Body.new()
		c.setup(k)
		c.place(Vector2.ZERO, 0.0, 50.0 / 3.6)
		c.brake = 1.0
		var t := 0.0
		while c.v.length() > 0.05 and t < 20.0: c.step(); t += STEP
		var stop := c.p.length()
		c.brake = 0.0; c.steer = 1.0
		c.place(Vector2.ZERO, 0.0)
		var lo := Vector2.INF; var hi := -Vector2.INF
		for i in 240 * 45:
			c.gas = 0.25 if c.forward < 2.0 else 0.0
			c.step()
			if i > 2400: lo = lo.min(c.wheel_place(1)); hi = hi.max(c.wheel_place(1))
		var circle := hi.x - lo.x
		c.steer = 0.0; c.gas = 1.0
		c.place(Vector2.ZERO, 0.0)
		t = 0.0
		var to50 := 0.0
		while c.forward < 27.7 and t < 50.0:
			c.step(); t += STEP
			if to50 == 0.0 and c.forward > 50.0 / 3.6: to50 = t
		var quick := t
		for i in 240 * 60: c.step()
		var top := c.forward * 3.6
		# a hard corner, and the handbrake
		c.place(Vector2.ZERO, 0.0, 14.0); c.steer = 1.0
		for i in 480:
			c.gas = clampf((14.0 - c.forward) * 0.5, 0.0, 1.0)
			c.step()
		var grip := c.w * c.forward / 9.81
		var lean := rad_to_deg(absf(c.roll))
		c.place(Vector2.ZERO, 0.0, 14.0); c.gas = 0.0
		for i in 60: c.step()
		c.hand = true
		var slide := 0.0
		for i in 240: c.step(); slide = maxf(slide, rad_to_deg(absf(atan2(c.across, c.forward))))
		c.hand = false; c.steer = 0.0
		print("CAR %-9s stops from 50 in %.1f m (real %.1f)  circle %.1f m (%.1f)  0 to 50 in %.1f s, to 100 in %.1f (%.1f)  top %.0f km/h  corner %.2f g leaning %.1f  handbrake slide %.0f deg" % [
			m, stop, k["stop"], circle, k["circle"], to50, quick, k["quick"], top, grip, lean, slide])
		expect(near_to(stop, k["stop"], 0.13), "%s stops in %.1f m, really %.1f" % [m, stop, k["stop"]])
		expect(near_to(circle, k["circle"], 0.04), "%s turns in %.1f m, really %.1f" % [m, circle, k["circle"]])
		if k["top"] * 3.6 < 180.0: expect(near_to(top, k["top"] * 3.6, 0.03), "%s runs up to %.0f km/h, not %.0f" % [m, top, k["top"] * 3.6])
		# (no measured run to 50 was found for the heavy ones: never faster than all of the engine's power would do it, nor near half as fast)
		var least: float = 0.5 * float(k["mass"]) * pow(50.0 / 3.6, 2.0) / float(k["power"])
		if k["quick"] == 0.0: expect(to50 > least and to50 < least * 2.2, "%s reaches 50 in %.1f s; its engine alone would take %.1f" % [m, to50, least])
		if k["quick"] > 0.0: expect(near_to(quick, k["quick"], 0.13), "%s reaches 100 in %.1f s, really %.1f" % [m, quick, k["quick"]])
		expect(slide > 10.0, "%s: the handbrake slides the rear" % m)
		expect(grip > 0.4 and lean > 1.0 and lean < 9.0, "%s leans as it corners" % m)
		feel[m] = [stop / 10.0, circle / 10.0, to50 / 3.0, grip * 1.5, lean / 4.0, top / 180.0]
	for a in feel:
		for b in feel:
			if a >= b: continue
			var far := 0.0
			for i in 6: far += absf(feel[a][i] - feel[b][i])
			expect(far > 0.2, "%s and %s drive alike (%.2f)" % [a, b, far])
	for m in Kinds.KINDS:
		wheels_of(m)
		# the driver sits inside: behind the foot of the windscreen, over it, under the roof, the wheel between
		var k: Dictionary = Kinds.of(m)
		var seat: Vector3 = k["seat"]
		var back: float = seat.z - float(k["cowl"].y)
		expect(back > 0.4 and back < 1.6 and seat.y > k["cowl"].x and seat.y < k["brow"].y + 0.15 and absf(seat.x) < k["brow"].x + 0.1 and seat.x < 0.0, "%s: the seat is not in its cab" % m)
		if k.has("helm"): expect(k["helm"].y > 0.3 and k["helm"].y < back, "%s: the steering wheel is not before the driver" % m)
	over_a_kerb()
	for m in Kinds.KINDS: sees_ahead(m)

# From behind it, rolling along, the player sees a car (1.45 m high) standing 12 m ahead of the nose: part of its back at least.
func sees_ahead(m: String) -> void:
	var k: Dictionary = Kinds.of(m)
	var D = load("res://drive_camera.gd")
	var at: Array = D.PLACE.get(m, D.SEDAN)
	var eye := Vector3(0, float(at[1]), float(at[0]))
	var v: PackedVector3Array = load("res://life_meshes.gd").mesh(m).surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
	var z: float = -float(k["long"]) * 0.5 - 12.0
	# the highest thing of its own on the line to a point there: what hides it
	var clear := 0
	for h in range(3, 15):
		# (in its middle or to a side: a taxi's sign stands before the middle)
		var seen := false
		for x in [-0.6, 0.0, 0.6]:
			var free := true
			for i in range(0, v.size(), 3):
				if Geometry3D.segment_intersects_triangle(eye, Vector3(x, h * 0.1, z), v[i], v[i + 1], v[i + 2]) != null: free = false; break
			if free: seen = true; break
		if seen: clear += 1
	expect(clear >= 3, "%s: %d of 12 points of a car 12 m ahead can be seen from behind it" % [m, clear])
	print("AHEAD %-9s shows %d parts of 12 of a car 12 m ahead" % [m, clear])

# The mixer over a kerb of 0.15 m, slowly, and left with the kerb between its two rear axles: each of its wheels is drawn on the street under it.
func over_a_kerb() -> void:
	var k: Dictionary = Kinds.of("car_mixer")
	var axles: Vector3 = load("res://drive.gd").axles_of(k)
	var c := Body.new()
	c.setup(k)
	c.ground_at = func(_x: float, z: float) -> float: return 0.15 if z < -20.0 else 0.0
	c.place(Vector2.ZERO, 0.0)
	var off := 0.0
	var between := false
	for i in int(60.0 / STEP):
		c.gas = 0.35 if c.v.length() < 1.5 else 0.0
		c.brake = 0.0
		var at: Array = c.pose(1.0)
		var two: Vector2 = Vector2((at[0] * Vector3(-0.9, 0, axles.y)).z, (at[0] * Vector3(-0.9, 0, axles.z)).z)
		if two.x < -20.6 and two.y > -19.7: c.gas = 0.0; c.brake = 1.0; between = true
		c.step()
		if between and c.v.length() < 0.02:
			at = c.pose(1.0)
			for w in 4:
				var q: Vector3 = at[0] * Vector3(-0.9 if w % 2 == 0 else 0.9, 0, axles.y if w < 2 else axles.z)
				off = maxf(off, absf(q.y + at[1][2 + w % 2] + at[4][w] - float(c.ground_at.call(q.x, q.z))))
			break
	expect(between, "the mixer never got its rear axles to the kerb")
	expect(off < 0.03, "a wheel of the mixer is drawn %.2f m off the street" % off)
	print("KERB the mixer's rear wheels at most %.3f m off the street" % off)

# The wheels that turn are the model's own: it stands on the street at the axles and as wide as the sheet says, and nothing but
# wheels lies where life_drive.gdshader turns them (no triangle half in there).
func wheels_of(m: String) -> void:
	var k: Dictionary = Kinds.of(m)
	var D = load("res://drive.gd")
	var axles: Vector3 = D.axles_of(k)
	var t: Array = D.TYRES[m]
	var mesh: Mesh = load("res://life_meshes.gd").mesh(m)
	var v: PackedVector3Array = mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
	var of: Variant = mesh.surface_get_arrays(0)[Mesh.ARRAY_INDEX]
	expect(v.size() > 1000, "%s: no model to look at" % m)
	var off := 0.0
	var feet := {}
	var hub := func(p: Vector3) -> float: return Array([axles.x, axles.y, axles.z]).reduce(func(a, b): return a if absf(a - p.z) <= absf(b - p.z) else b)
	var into := func(p: Vector3) -> bool:
		return absf(p.x) > t[0] and absf(p.x) < t[1] and Vector2(p.y - k["wheel"], p.z - hub.call(p)).length() < float(k["wheel"]) + 0.004
	for p in v:
		if p.y > 0.02: continue
		if not into.call(p): off = maxf(off, minf(absf(absf(p.x) - t[0]), absf(absf(p.x) - t[1])) + 0.001)
		feet["%s %.1f" % ["left" if p.x < 0.0 else "right", hub.call(p)]] = true
	var half := 0
	var n: int = of.size() if of != null and not of.is_empty() else v.size()
	for i in range(0, n, 3):
		var inside := 0
		for j in 3: inside += int(into.call(v[of[i + j]] if n != v.size() or of != null and not of.is_empty() else v[i + j]))
		if inside == 1 or inside == 2: half += 1
	expect(off < 0.02, "%s stands %.2f m beside its wheels" % [m, off])
	expect(feet.size() == (6 if m == "car_mixer" else 4), "%s stands on %s" % [m, feet.keys()])
	expect(half == 0, "%s: %d faces half in a wheel would be torn as it turns" % [m, half])

# ------------------------------------------------------------------ walls

class Empty extends "res://car_walls.gd":
	func near(_p: Vector2, _reach: float, _lo := 0.25, _hi := 2.0) -> Array: return []
	func land(_p: Vector2) -> bool: return true

class Nobody:
	var world = null
	var hero = {"grid": {}}
	var B := []

func part_walls() -> void:
	var walls := Walls.new()
	walls.begin(Nobody.new())
	var solid: Array = [
		Walls._ring(PackedVector2Array([Vector2(-60, -30), Vector2(60, -30), Vector2(60, 0), Vector2(-60, 0)]), 0.0, 30.0),      # a long wall, its face at z = 0
		Walls._ring(PackedVector2Array([Vector2(60, -30), Vector2(160, -30), Vector2(160, 0), Vector2(60, 0)]), 0.0, 30.0),      # and the next house, wall to wall
		Walls._ring(PackedVector2Array([Vector2(-61, -31), Vector2(161, -31), Vector2(161, 1), Vector2(-61, 1)]), 3.1, 4.5)]        # and a roof over both, wider than they are
	walls.rings_of(solid)
	var worst := 0.0
	var tries := 0
	for m in Kinds.KINDS:
		var k: Dictionary = Kinds.of(m)
		var half := Vector2(k["long"], k["wide"]) * 0.5
		for deg in [0, 8, 25, 45, 70, 82]:
			for at in [0.0, 58.0, 61.0]:
				var c := Body.new()
				c.setup(k)
				var yaw := deg_to_rad(deg)
				c.place(Vector2(at, 0) - Vector2(-sin(yaw), -cos(yaw)) * 14.0, yaw, k["top"])
				c.gas = 1.0
				tries += 1
				var high := 0.0
				for i in 480:
					c.step()
					walls.meet(c, solid, half, k["high"])
					high = maxf(high, c.heave)
					for q in corners(c, half): worst = maxf(worst, -q.y)
				expect(c.middle().y > 0.0, "%s at %d degrees went through the wall" % [m, deg])
				expect(c.v.length() < float(k["top"]) * 1.05, "%s at %d degrees was thrown off the wall" % [m, deg])
				expect(high < 0.25, "%s at %d degrees jumped %.2f m" % [m, deg, high])
	expect(worst < 0.3, "a corner was %.2f m inside a wall" % worst)
	# at a house's corners from all round
	var house := Walls._ring(PackedVector2Array([Vector2(3.7, -28.75), Vector2(0.8, -34.5), Vector2(-3.0, -32.6), Vector2(0.0, -26.9)]), 0.0, 3.2)
	var lot: Array = [house, Walls._ring(Geometry2D.offset_polygon(house.pts, 0.6)[0], 3.1, 4.5)]
	walls.rings_of(lot)
	var into := 0
	for i in 360:
		var k: Dictionary = Kinds.of(Kinds.KINDS.keys()[i % Kinds.KINDS.size()])
		var half := Vector2(k["long"], k["wide"]) * 0.5
		var c := Body.new()
		c.setup(k)
		var f := Vector2.from_angle(TAU * i / 360.0)
		c.place(house.pts[i % 4] + Vector2(cos(i * 1.7), sin(i * 2.3)) * 0.8 - f * 14.0, atan2(-f.x, -f.y), k["top"])
		c.gas = 1.0
		for j in 360:
			c.step()
			walls.meet(c, lot, half, k["high"])
			if Geometry2D.is_point_in_polygon(c.middle(), house.pts): into += 1; break
	expect(into == 0, "%d of 360 got into the house by its corners" % into)
	# into a post, a parked car and its corner
	var post := Walls.Solid.new()
	post.kind = Walls.POST; post.at = Vector2(0.3, -20); post.r = 0.13; post.box = Rect2(post.at, Vector2.ZERO).grow(0.13)
	var box := Walls.Solid.new()
	box.kind = Walls.BOX
	Walls.turn_box(box, Vector2(0.9, -20), Vector2(0.97, 0.26).normalized(), 0.91, 2.45)
	for o in [post, box]:
		for m in Kinds.KINDS:
			var k: Dictionary = Kinds.of(m)
			var half := Vector2(k["long"], k["wide"]) * 0.5
			for x in [-1.2, -0.5, 0.0, 0.6, 1.3]:
				var c := Body.new()
				c.setup(k)
				c.place(Vector2(x, 0), 0.0, k["top"])
				c.gas = 1.0
				var deep := 0.0
				for i in 360:
					c.step()
					walls.meet(c, [o], half, k["high"])
					var hit: Array = walls._touch(o, c.middle(), c.fwd(), c.right(), half)
					if not hit.is_empty(): deep = maxf(deep, hit[1])
				expect(deep < 0.05, "%s was left %.2f m inside what it hit" % [m, deep])
				expect(c.v.length() < float(k["top"]) * 1.05 and absf(c.w) < 9.0, "%s was flung off: %.0f m/s, turning %.1f" % [m, c.v.length(), c.w])
	# kerbs, straight on and along, at every speed: a bump, no leap
	for m in Kinds.KINDS:
		var k: Dictionary = Kinds.of(m)
		for speed in [3.0, 12.0, 25.0, float(k["top"])]:
			for deg in [0, 60, 85]:
				var c := Body.new()
				c.setup(k)
				c.ground_at = func(_x, z): return 0.15 if z < -20.0 else 0.04
				c.place(Vector2.ZERO, deg_to_rad(deg), speed)
				var high := 0.0
				var tip := 0.0
				for i in 480:
					c.step()
					high = maxf(high, c.heave)
					tip = maxf(tip, maxf(absf(c.roll), absf(c.pitch)))
				expect(high < 0.45 and tip < 0.25, "%s over a kerb at %.0f m/s: up %.2f m, tipped %.0f degrees" % [m, speed, high, rad_to_deg(tip)])
				expect(is_finite(c.p.x) and c.v.length() <= speed + 0.5, "%s over a kerb at %.0f m/s keeps its head" % [m, speed])
	print("WALLS %d runs into a wall at top speed, deepest corner %.2f m" % [tries, worst])

func corners(c, half: Vector2) -> Array:
	var m: Vector2 = c.middle()
	var f: Vector2 = c.fwd() * half.x
	var r: Vector2 = c.right() * half.y
	return [m + f + r, m + f - r, m - f + r, m - f - r]

# ------------------------------------------------------------------ a real town

func start_town(payload: String) -> void:
	RenderingServer.render_loop_enabled = false
	s = load("res://shell.tscn").instantiate()
	root.add_child(s)
	await process_frame
	s.set_process(false)
	await s._apply_city(JSON.parse_string(FileAccess.get_file_as_string(payload)))
	s.life.process_mode = Node.PROCESS_MODE_DISABLED        # (the people need a picture to be drawn in)
	s.walk_flights = false
	s.life.flow._work(true)

func parked() -> Array:
	var out := []
	for kind in Walls.CARS:
		var rows: Dictionary = s.world.streets.parked(kind)
		for cell in rows:
			for it in rows[cell]: out.append([kind, it[0]])
	return out

func walk_to(x: Transform3D, side: float, along := 0.0) -> void:
	var d := x.basis.x.normalized() * side
	var at := x.origin + d * 1.9 + x.basis.z.normalized() * along
	s.set_walking(true, {"at": Vector2(at.x, at.z), "yaw": atan2(d.x, d.z)})
	s.hero.pos = Vector3(at.x, 0.1, at.z)
	s.hero.state = s.hero.GROUND
	s.ride._round_at = Vector2.INF

func go(secs: float, keys := {}, dt := 1.0 / 60.0) -> void:
	s.ride.held = keys
	for i in int(round(secs / dt)):
		if s.ride.eye.clock >= 0.0: s.ride.eye.clock += dt
		s._walk_step(dt)

func get_in() -> bool:
	go(0.25)
	s.walk_ride()
	for i in 60:
		if s.ride.state == s.ride.DRIVE: return true
		go(0.1)
	return false

# Every parked car the lists on the card draw now, read back from there: a place in decimetres -> how many copies. Without
# a card (--headless) nothing is drawn, and nothing is looked at.
func all_drawn(near := Vector2.INF) -> Dictionary:
	var at := {}
	var card := RenderingServer.get_rendering_device()
	if card == null: return at
	var st = s.world.streets
	var lists := {}
	for key in st.car_lists:
		if not key[0] is String and key[0] != st._cars_in: continue      # (the rows of the look that is not on)
		for l in (st.car_lists[key][1] if key[0] is String else st.car_lists[key]): lists[l[0]] = l[2]
	for mm: MultiMesh in lists:
		if near != Vector2.INF and Vector2(lists[mm].x, lists[mm].z).distance_to(near) > 900.0: continue
		var rows := card.buffer_get_data(RenderingServer.multimesh_get_buffer_rd_rid(mm.get_rid()), 0, mm.instance_count * 80).to_float32_array()
		for i in mm.instance_count:
			var r := i * 20
			if Vector3(rows[r], rows[r + 4], rows[r + 8]).length() < 0.01: continue
			var o := Vector2(rows[r + 3] + lists[mm].x, rows[r + 11] + lists[mm].z)
			var k := Vector2i((o * 10.0).round())
			at[k] = at.get(k, 0) + 1
	return at

# is the car that was taken away really gone: not to be taken, and not drawn
func drawn_or_not(st, c: Array) -> bool:
	var at := Vector2(c[4].origin.x, c[4].origin.z)
	return not st.cars_near(at, 0.5).any(func(e): return e[0] == c[0] and e[2] >= 0)

func drawn_at(at: Vector2) -> int:
	var n := 0
	var all := all_drawn(at)
	for k in all:
		if Vector2(k).distance_to(at * 10.0) < 1.5: n += all[k]
	return n

func part_town() -> void:
	# every parked car in town can be taken, each goes from every list that draws it, and comes back
	s.set_walking(true, {"at": Vector2.ZERO, "yaw": 0.0})
	var st = s.world.streets
	var before := all_drawn()
	var every: Array = st.cars_near(Vector2.ZERO, 1e5)
	for c in every: st.take_car(c)
	var none := all_drawn()
	expect(none.is_empty(), "%d cars are still drawn with all %d taken, such as %s" % [none.size(), every.size(), str(none).left(300)])
	expect(st.cars_near(Vector2.ZERO, 1e5).is_empty(), "a taken car can be taken again")
	for c in every: st.take_car(c, true)
	expect(all_drawn() == before, "the cars taken and put back are not drawn as before")
	print("TOWN %d parked cars, drawn at %d places" % [every.size(), before.size()])
	if before.is_empty(): print("TOWN (no card: what is drawn was not looked at; run it under xvfb-run with --rendering-method forward_plus)")
	else: expect(before.size() >= every.size() * 0.97, "%d cars are drawn of %d" % [before.size(), every.size()])
	# with the other look come other rows: who was driven off in is missing there too, and both are whole once all are back
	var look = load("res://photo_look.gd")
	var look_was: bool = look.on
	var some: Array = every.filter(func(c): return c[2] >= 0).slice(0, 60)
	for c in some: st.take_car(c)
	for turn in 2:
		look.on = not look.on
		st._photo_roads()
		expect((int(st._cars_in) > 0) == look.on, "the other look's cars do not stand")
		for c in some: expect(c.is_empty() or drawn_or_not(st, c), "a car driven off in stands there again with the other look")
	expect(look.on == look_was, "the look is not what it was")
	for c in some: if not c.is_empty(): st.take_car(c, true)
	expect(all_drawn() == before, "after the look was switched twice the parked cars are not as before")
	print("TOWN the look switched twice with %d cars gone, %d of them with no place in the other look" % [some.size(), some.filter(func(c): return c.is_empty()).size()])
	s.set_walking(false)
	var all := parked()
	all.shuffle()
	var done := 0
	var longest := 0.0
	var step_in := 0.0
	for e in all.slice(0, 40):
		var x: Transform3D = e[1]
		walk_to(x, 1.0 if randf() < 0.5 else -1.0, randf_range(-1.5, 1.5))
		go(0.3)
		if s.ride.near.is_empty(): continue
		var n: Dictionary = s.ride.near
		var was: Vector2 = n["at"]
		var eye: Vector3 = s.cam.global_position
		s.walk_ride()
		expect(s.ride.car != null and s.ride.car.model == n["model"] and s.ride.car.paint == n["paint"], "the car driven is the one picked")
		expect(s.ride.car.body.middle().distance_to(was) < 0.01 and absf(wrapf(s.ride.car.body.yaw - n["yaw"], -PI, PI)) < 0.001, "it stands where the parked one stood")
		if n.has("home"): expect(drawn_at(was) == 0, "the parked one is still drawn: %s %s %s" % [n["model"], was, str(n["home"]).left(200)])
		expect(s.world.streets.cars_near(was, 0.5).is_empty(), "the parked one can be got into again")
		var t := 0.0
		while s.ride.state != s.ride.DRIVE and t < 8.0:
			go(1.0 / 60.0); t += 1.0 / 60.0
			var moved: float = s.cam.global_position.distance_to(eye)
			if moved > step_in:
				step_in = moved
				if moved > 0.5: print("  the eye: %.2f m in state %d at %.2f s, from %s to %s, car %s" % [moved, s.ride.state, t, eye, s.cam.global_position, was])
			eye = s.cam.global_position
		expect(s.ride.state == s.ride.DRIVE, "got in")
		longest = maxf(longest, t)
		# off somewhere, and out again
		go(randf_range(0.5, 4.0), {"gas": 1, ["left", "right", "none"].pick_random(): 1})
		go(randf_range(0.0, 2.0), {"brake": 1})
		out_and_look("after a drive")
		done += 1
	expect(done >= 25, "only %d cars got into" % done)
	# out of a car pushed against walls, into corners, at the water: always free ground
	walk_to(all[0][1], 1.0)
	if get_in():
		var tried := 0
		for i in 600:
			if tried >= 60: break
			var at: Transform3D = all[(i * 37) % all.size()][1]
			s.ride.car.body.place(Vector2(at.origin.x, at.origin.z) + Vector2.from_angle(randf() * TAU) * randf_range(3.0, 14.0), randf() * TAU)
			s.ride.walls.want(s.ride.car.body.p, 60.0); s.ride.walls.work(0)
			if not s.ride._fits(s.ride.car.body.middle(), s.ride.car.body.fwd(), Vector2.ZERO): continue      # (nobody is set down in another car)
			tried += 1
			s.ride._gather(true)
			s.ride._guard()
			go(1.0, {"gas": 1, ["left", "right"].pick_random(): 1})
			out_and_look("against something")
			s.walk_ride()
			if s.ride.state == s.ride.FOOT: s.ride._take(s.ride.near) if not s.ride.near.is_empty() else null
			for j in 80:
				if s.ride.state == s.ride.DRIVE: break
				go(0.1)
			if s.ride.state != s.ride.DRIVE: expect(false, "could not get back in"); break
	print("TOWN %d cars got into, the longest in %.1f s; the eye moved %.2f m in a frame at most" % [done, longest, step_in])
	expect(longest < 5.5, "getting in took %.1f s" % longest)
	expect(step_in < 0.5, "the eye jumped %.2f m getting in" % step_in)
	s.set_walking(false)
	expect(s.ride.state == s.ride.FOOT and s.ride.car == null, "leaving street view leaves the car")

func out_and_look(when: String) -> void:
	s.walk_ride()
	for i in 120:
		if s.ride.state == s.ride.FOOT: break
		go(0.1)
	expect(s.ride.state == s.ride.FOOT, "got out " + when)
	if s.ride.left.is_empty(): expect(false, "the car was not left " + when); return
	var q := Vector2(s.hero.pos.x, s.hero.pos.z)
	expect(s.ride.walls.room(q, 0.25), "got out into something at %s %s" % [q, when])
	expect(not inside_building(q), "got out into a building at %s %s" % [q, when])
	for c in s.ride.left: expect(not s.ride._in_box(q, c, 0.2), "got out into a car at %s %s" % [q, when])
	var was := q
	go(0.3)
	q = Vector2(s.hero.pos.x, s.hero.pos.z)
	expect(q.distance_to(was) < 0.3, "pushed %.2f m after getting out %s" % [q.distance_to(was), when])
	go(0.2)
	expect(not s.ride.near.is_empty(), "the car left can be got into again %s: %s from %s, looking %.1f" % [when, q, s.ride.left[-1].body.middle(), s.yaw])

func inside_building(q: Vector2) -> bool:
	for v in s.B:
		if v["y0"] < 1.0 and v["y1"] > 1.0 and v["aabb"].has_point(Vector3(q.x, v["aabb"].position.y + 0.01, q.y)) and Geometry2D.is_point_in_polygon(q, v["ring"]): return true
	return false

# ------------------------------------------------------------------ the controller

func pad_go(secs: float, axes := {}, buttons := []) -> void:
	for a in [JOY_AXIS_LEFT_X, JOY_AXIS_LEFT_Y, JOY_AXIS_RIGHT_X, JOY_AXIS_RIGHT_Y, JOY_AXIS_TRIGGER_LEFT, JOY_AXIS_TRIGGER_RIGHT]:
		var e := InputEventJoypadMotion.new()
		e.device = 0; e.axis = a; e.axis_value = axes.get(a, 0.0)
		Input.parse_input_event(e)
	for b in [JOY_BUTTON_A, JOY_BUTTON_B, JOY_BUTTON_X, JOY_BUTTON_Y, JOY_BUTTON_DPAD_UP, JOY_BUTTON_RIGHT_STICK]:
		var e := InputEventJoypadButton.new()
		e.device = 0; e.button_index = b; e.pressed = b in buttons
		Input.parse_input_event(e)
	Input.flush_buffered_events()
	for i in int(round(secs * 60.0)):
		s._pad_step(1.0 / 60.0)
		s._walk_step(1.0 / 60.0)

func part_pad() -> void:
	s.pad_sure = true
	walk_to(parked()[2][1], 1.0)
	var r = s.ride
	pad_go(0.5)
	expect(not r.near.is_empty() and not r.said.has("pad"), "a car to get into, and no controller touched yet")
	pad_go(0.1, {JOY_AXIS_LEFT_Y: -0.05})
	expect(not s.pad_last, "a stick that does not quite rest is no hand on it")
	pad_go(0.1, {}, [JOY_BUTTON_Y])
	pad_go(4.0)
	expect(r.state == r.DRIVE, "Y gets in")
	if r.state != r.DRIVE: return
	expect(r.said.get("pad", "") == "xbox", "the page is not told that the controller is in hand")
	var b = r.car.body
	var far := []
	for pull in [0.35, 0.65, 1.0]:
		on_lane(3)
		b.v = Vector2.ZERO
		pad_go(0.3)
		var from: Vector2 = b.p
		pad_go(2.0, {JOY_AXIS_TRIGGER_RIGHT: pull})
		far.append(b.p.distance_to(from))
	on_lane(3)
	b.v = Vector2.ZERO
	pad_go(0.3)
	var from_: Vector2 = b.p
	pad_go(2.0, {JOY_AXIS_TRIGGER_RIGHT: 1.0, JOY_AXIS_TRIGGER_LEFT: 0.11})
	expect(b.p.distance_to(from_) > far[2] * 0.95, "a finger resting on the brake holds it: %.1f m" % b.p.distance_to(from_))
	# with the cursor free it rolls on by itself; with a card open, or another window in front, it stops, whatever is pulled
	s.walk_paged = true
	for c in [[false, false], [true, false], [false, true]]:
		expect(on_open_road(12, 30.0), "no open road to roll on")
		b.v = b.fwd() * 9.0
		for j in 4: b.spin[j] = 9.0 / float(r.car.k["wheel"])
		pad_go(0.1, {JOY_AXIS_RIGHT_X: 0.5})
		s.walk_desk = c[0]; s.walk_away = c[1]; s.pad_front = not c[1]
		r.hardest = 0.0
		pad_go(1.2, {JOY_AXIS_TRIGGER_RIGHT: 0.5} if c[0] or c[1] else {})
		expect(r.hardest < 0.5, "it met something, which says nothing of its brakes")
		if c == [false, false]: expect(b.speed() > 7.0, "it brakes by itself with the controller in hand: %.1f m/s" % b.speed())
		else: expect(b.speed() < 4.0, "it drives on with a %s: %.1f m/s" % ["card open" if c[0] else "window in front", b.speed()])
	s.walk_desk = true
	pad_go(0.1, {}, [JOY_BUTTON_Y])
	pad_go(0.3)
	expect(r.state == r.DRIVE, "Y gets out from under a card")
	s.walk_desk = false; s.walk_away = false; s.pad_front = true; s.walk_paged = false
	expect(far[0] > 0.3 and far[1] > far[0] * 1.3 and far[2] > far[1] * 1.1, "the further the trigger the more gas: %s" % [far])
	var bend := []
	for x in [-1.0, -0.5, 0.5, 1.0]:
		on_lane(3)
		b.v = b.fwd() * 6.0
		for j in 4: b.spin[j] = 6.0 / float(r.car.k["wheel"])
		pad_go(0.6, {JOY_AXIS_LEFT_X: x})
		bend.append(b.wheel_angle)
	expect(bend[0] > bend[1] * 2.7 and bend[1] > 0.02 and absf(bend[0] + bend[3]) < 0.02 and absf(bend[1] + bend[2]) < 0.02, "the stick does not steer finely: %s" % [bend])
	on_lane(3)
	b.v = b.fwd() * 14.0
	pad_go(1.5, {JOY_AXIS_TRIGGER_LEFT: 1.0})
	expect(b.speed() < 3.0, "the left trigger brakes: still %.1f m/s" % b.speed())
	on_lane(3)
	b.v = b.fwd() * 14.0
	pad_go(0.2, {JOY_AXIS_LEFT_X: 1.0}, [JOY_BUTTON_A])
	expect(b.hand, "A is the handbrake")
	on_lane(3)
	pad_go(1.5, {JOY_AXIS_RIGHT_Y: -1.0})
	expect(s.walk_pitch > 1.5, "the right stick looks straight up: %.2f" % s.walk_pitch)
	var was: bool = r.eye.first
	pad_go(0.1, {}, [JOY_BUTTON_X])
	pad_go(0.1)
	expect(r.eye.first != was, "X changes the view")
	pad_go(0.1, {}, [JOY_BUTTON_RIGHT_STICK])
	pad_go(0.1)
	expect(r.eye.first == was, "the right stick pressed changes it too")
	r.eye.first = was
	on_lane(3)
	var yaw: float = b.yaw
	pad_go(0.3)
	b.place(b.p, yaw + 2.0)
	pad_go(0.3)
	expect(absf(wrapf(b.yaw - yaw, -PI, PI)) > 1.2, "it stands across the road")
	pad_go(0.1, {}, [JOY_BUTTON_DPAD_UP])
	pad_go(0.5)
	expect(absf(sin(b.yaw - yaw)) < 0.35, "up on the pad sets it back along the road: %.2f" % wrapf(b.yaw - yaw, -PI, PI))
	# into the first wall ahead
	s.pad_knock = 0.0
	for i in 40:
		on_free_lane(i)
		b.yaw += 1.3
		b.v = b.fwd() * 12.0
		pad_go(1.0, {JOY_AXIS_TRIGGER_RIGHT: 1.0})
		if s.pad_knock > 0.0: break
	expect(s.pad_knock > 0.1, "a knock is felt in the hands")
	# the page has keys down: they count, and the prompt names the key again
	on_open_road(3, 20.0)
	s.walk_keys = ["KeyW"]
	pad_go(0.5)
	expect(not r.said.has("pad") and b.forward > 0.5, "the keys take over from it")
	s.walk_keys = []
	pad_go(0.1, {JOY_AXIS_TRIGGER_LEFT: 1.0}, [JOY_BUTTON_Y])
	pad_go(6.0, {JOY_AXIS_TRIGGER_LEFT: 1.0})
	expect(r.state == r.FOOT and s.hero.state == s.hero.GROUND, "Y gets out, and the trigger still held does nothing: %d" % s.hero.state)
	pad_go(0.5)
	# and where he is put out of it by something else
	s.set_walking(true, {"at": Vector2(s.hero.pos.x, s.hero.pos.z), "yaw": s.yaw})
	r.near = {"car": r.left[-1], "at": r.left[-1].body.middle(), "model": r.left[-1].model}
	r._take(r.near)
	pad_go(5.0)
	expect(r.state == r.DRIVE, "in again")
	pad_go(0.5, {JOY_AXIS_TRIGGER_RIGHT: 1.0})
	r.leave()
	pad_go(1.0, {JOY_AXIS_TRIGGER_RIGHT: 1.0})
	expect(s.hero.state == s.hero.GROUND and not s.hero.line_on, "the gas still held throws no line")
	pad_go(0.5)
	s.pad_sure = false
	s.pad_last = false
	s.set_walking(false)
	print("PAD gas %s m in 2 s, wheels %s, %s" % [far, bend, r.said])

# ------------------------------------------------------------------ frames

func on_lane(i: int) -> void:
	var lanes: Array = s.life.flow.lanes_near(Vector2(s.ride.car.body.p.x, -s.ride.car.body.p.y), 200.0)
	var spot: Array = lanes[i % lanes.size()]
	var heading := atan2(-spot[1].x, spot[1].y)
	s.ride.car.body.place(Vector2(spot[0].x, -spot[0].y), heading)
	s.ride.walls.want(s.ride.car.body.p, 150.0); s.ride.walls.work(0)
	s.ride._gather(true)
	s.ride.acc = 0.0

# the same, on the first lane from the k-th on where nobody is
func on_free_lane(k: int) -> void:
	var fl = s.life.flow
	for i in 60:
		on_lane(k + i)
		fl.eye = Vector3(s.ride.car.body.p.x, 2.0, s.ride.car.body.p.y)
		fl._round_eye = Vector3.INF
		fl._pool()
		if fl.live.free_at(s.ride.car.body.middle(), 8.0): return

# and where the road ahead is free for so many metres, of walls, parked cars and the traffic
func on_open_road(k: int, far: float) -> bool:
	for i in range(k, k + 400):
		on_lane(i)
		var b = s.ride.car.body
		s.ride.walls.want(b.middle(), far + 60.0); s.ride.walls.work(0)
		var on := range(0, int(far), 2).map(func(m): return b.middle() + b.fwd() * float(m))
		if on.all(func(q): return s.ride.walls.room(q, 1.6, s.ride.car.solid) and s.life.flow.live.free_at(q, 6.0)): return true
	return false

func part_frames() -> void:
	walk_to(parked()[3][1], 1.0)
	expect(get_in(), "got in")
	on_lane(0)
	var start: Array = [s.ride.car.body.p, s.ride.car.body.yaw]
	# the same hands, asked at each step: any frame rate must give the very same path. And through the keys, which are read
	# once a frame: the same to within a step or two.
	var exact := {}
	var keyed := {}
	var full = s.ride.walls
	var empty := Empty.new()
	empty.begin(s)
	for fps in [60, 30, 97, 240]:
		for way in [exact, keyed]:
			s.ride.walls = full if way == exact else empty
			s.ride.car.body.ground_at = s.ride.walls.height
			s.ride.car.body.place(start[0], start[1])
			s.ride._gather(true)
			s.ride.acc = 0.0
			s.ride._steps = 0
			var hands := func(t: float) -> Dictionary:
				var h := {}
				if t < 5.0 or t > 6.0: h["gas"] = 1
				if t > 2.0 and t < 2.6 or t > 7.0 and t < 7.5: h["left"] = 1
				if t > 3.5 and t < 4.2: h["right"] = 1
				if t > 5.0 and t < 5.8: h["brake"] = 1
				if t > 7.2 and t < 7.9: h["hand"] = 1
				return h
			if way == exact: s.ride.script_ = func(b, n: int):
				var h: Dictionary = hands.call(n / 240.0)
				s.ride.drive_with(b, h.get("gas", 0), h.get("brake", 0), float(h.get("left", 0)) - float(h.get("right", 0)), h.has("hand"))
			var path := []
			var jump := 0.0
			var last: Vector3 = Vector3.INF
			var pace := 0.0
			for i in fps * 9:
				if way == keyed: s.ride.held = hands.call(i / float(fps))
				s._walk_step(1.0 / fps)
				if (i + 1) % fps == 0: path.append(s.ride.car.body.p)
				# and drawn evenly: the car goes as far in each frame as its speed says
				var at: Vector3 = s.ride.car.drawn.origin
				if last != Vector3.INF:
					var went := Vector2(at.x - last.x, at.z - last.z).length()
					if i > fps and absf(went * fps - pace) > jump: jump = absf(went * fps - pace)
					pace = went * fps
				last = at
			s.ride.script_ = Callable()
			way[fps] = path
			if way == keyed:
				# (a place is known to the last digit of a 32 bit number, 0.12 mm from 1,024 m out: two of them a frame, both ways)
				var digit := pow(2.0, floorf(log(maxf(absf(last.x), absf(last.z))) / log(2.0)) - 23.0)
				print("FRAMES at %d: the largest change of speed between two frames %.2f m/s, %.2f of it the last digit at most" % [fps, jump, 2.83 * digit * fps])
				expect(jump < 20.0 / fps + 2.83 * digit * fps, "drawn unevenly at %d: %.2f m/s between two frames" % [fps, jump])
	s.ride.walls = full
	s.ride.car.body.ground_at = full.height
	for fps in [30, 97, 240]:
		for i in 9:
			var off: float = exact[fps][i].distance_to(exact[60][i])
			# (a frame rate that does not divide the steps stands up to one step short of the second)
			expect(off < (0.13 if fps == 97 else 1e-6), "after %d s at %d frames a second the car is %.4f m from where it is at 60" % [i + 1, fps, off])
		expect(keyed[fps][4].distance_to(keyed[60][4]) < 1.2, "with the keys, %d frames a second: %.2f m apart after 5 s" % [fps, keyed[fps][4].distance_to(keyed[60][4])])
	s.set_walking(false)

# ------------------------------------------------------------------ the eye

func part_eye() -> void:
	walk_to(parked()[7][1], 1.0)
	expect(get_in(), "got in")
	s.ride.eye.clock = 0.0
	var most := 0.0
	var behind := 0
	var walls_hit := 0
	var seen := 0
	for run_ in 6:
		on_lane(run_ * 41)
		s.ride.eye.first = run_ % 2 == 1
		s.ride.eye.begin(s.ride.car)
		s.walk_pitch = -0.1
		var was: Basis
		# the view swept straight up and straight down while turning and driving
		for i in 60 * 12:
			var t := i / 60.0
			var up := 0.045 if fmod(t, 6.0) < 3.0 else -0.045
			s.walk_look(0.03 * sin(t), up)
			s.ride.eye.looked = s.ride.eye.clock
			go(1.0 / 60.0, {"gas": 1} if fmod(t, 4.0) < 2.0 else {"brake": 1, "left": 1} if run_ < 3 else {"brake": 1})
			var b: Basis = s.cam.global_basis
			if i > 0: most = maxf(most, rad_to_deg(Quaternion(was.orthonormalized()).angle_to(Quaternion(b.orthonormalized()))))
			was = b
			expect(b.y.y > -1e-4, "the picture is upside down")
			expect(absf(s.walk_pitch) <= PI / 2, "the view went past straight up")
			var car: Transform3D = s.ride.car.drawn
			if not s.ride.eye.first and s.ride._glide >= 1.0:
				seen += 1
				var eye := Vector2(s.cam.global_position.x, s.cam.global_position.z)
				if inside_building(eye) and s.cam.global_position.y < 12.0: walls_hit += 1
				if s.walk_pitch > 1.2: expect(s.ride.eye.shown < 0.05, "the car stands before the sky: %.2f" % s.ride.eye.shown)
				if s.walk_pitch > 1.2: expect(s.cam.global_position.y - car.origin.y < 1.6, "the eye is low when it looks up")
	expect(walls_hit == 0, "the eye was in a wall in %d of %d frames" % [walls_hit, seen])
	expect(most < 8.0, "the view turned %.1f degrees in one frame" % most)
	# it stays where the player looks while they look up, and comes back behind once they drive on without touching the mouse
	s.ride.eye.first = false
	on_lane(3)
	s.ride.eye.begin(s.ride.car)
	s.walk_pitch = 1.2
	s.ride.eye.looked = s.ride.eye.clock
	go(4.0, {"gas": 0.3})
	expect(absf(s.walk_pitch - 1.2) < 1e-4, "looking up, the view came back by itself")
	s.walk_pitch = 0.0
	s.yaw = s.ride.car.body.yaw + 2.0
	s.ride.eye.looked = s.ride.eye.clock
	var full = s.ride.walls
	s.ride.walls = Empty.new()
	s.ride.walls.begin(s)
	on_lane(3)
	go(0.6, {"gas": 1})
	expect(absf(wrapf(s.yaw - s.ride.car.body.yaw, -PI, PI)) > 1.5, "the view came back at once")
	go(4.0, {"gas": 1})
	expect(absf(wrapf(s.yaw - s.ride.car.body.yaw, -PI, PI)) < 0.35, "the view did not come back behind the car: %.2f" % wrapf(s.yaw - s.ride.car.body.yaw, -PI, PI))
	s.ride.walls = full
	print("EYE at most %.1f degrees between two frames, in a wall 0 of %d" % [most, seen])
	# getting out in the road among the traffic, looking any way: the eye keeps its distance, and the car can be got into again
	for i in 24:
		on_lane(i * 37)
		s.yaw = s.ride.car.body.yaw + i * 1.1
		s.walk_pitch = -0.05
		s.ride.eye.looked = s.ride.eye.clock
		go(0.2)
		s.walk_ride()
		go(2.5)
		var far: float = s.cam.global_position.distance_to(s.hero.at + Vector3(0, 1.5, 0))
		expect(far > 1.2, "out in the road the eye is %.2f m from the player's head" % far)
		if not get_in(): expect(false, "got in again in the road"); break
	s.ride.eye.clock = -1.0
	s.set_walking(false)

# ------------------------------------------------------------------ what a player does by accident

func part_odd(payload: String) -> void:
	var r
	var all := parked()
	# a card opens, or another window: the car brakes and stands, it does not drive itself; a key pressed all the same still drives it
	walk_to(all[20][1], 1.0)
	expect(get_in(), "got in")
	r = s.ride
	s.walk_paged = true; s.walk_page = true; s.walk_hold = false
	for speed in [0.0, 14.0]:
		on_lane(5)
		r.car.body.v = r.car.body.fwd() * speed
		for j in 4: r.car.body.spin[j] = speed / 0.33
		go(6.0)
		var at: Vector2 = r.car.body.p
		go(6.0)
		expect(r.car.body.p.distance_to(at) < 0.02 and not r.car.body.back, "nobody at the wheel, and it went %.1f m" % r.car.body.p.distance_to(at))
	on_lane(5)                      # (off whatever it ran up against)
	go(1.0, {"gas": 1})
	expect(r.car.body.forward > 2.0, "the keys do nothing while the cursor is free")
	s.walk_paged = false; s.walk_page = false
	# out, and the key again at once, or while still climbing out: the same car, never a second one
	for wait in [0.05, 0.3, 0.6, 0.93, 1.0, 1.1]:
		if r.state == r.FOOT: get_in()
		if r.state != r.DRIVE: go(2.0)
		go(1.5, {"gas": 1}); go(1.5, {"brake": 1})
		s.walk_ride()
		for i in 600:
			if r.state == r.STOPPING: go(1.0 / 60.0)
		if r.left.is_empty(): expect(false, "not out of the car: state %d, %.2f s after the last" % [r.state, wait]); break
		var stood: Vector2 = r.left[-1].body.middle()
		go(wait)
		s.walk_ride()
		go(0.1)
		expect(r.left.size() + (1 if r.car != null else 0) == 1, "%d cars after the key twice, %.2f s apart" % [r.left.size() + 1, wait])
		if r.car != null: expect(r.car.body.middle().distance_to(stood) < 1.0, "another car than the one just left")
		go(2.5)
	s.set_walking(false)
	r.forget()
	walk_to(all[30][1], 1.0)
	go(0.25)
	for i in 3: s.walk_ride(); go(1.0 / 60.0)
	expect(r.left.size() + (1 if r.car != null else 0) == 1, "in, out and in again makes %d cars" % (r.left.size() + 1))
	go(3.0)
	expect(r.state == r.DRIVE or get_in(), "got in")
	# the handbrake still held as the player gets out is no jump, and the car left is whole again, whichever way he looks
	for i in 24:
		if r.state != r.DRIVE: get_in()
		s.yaw = r.car.body.yaw + i * TAU / 24.0
		s.walk_pitch = [-0.1, 0.5, 1.2][i % 3]
		s.walk_ride()
		go(0.5, {"hand": 1})
		s.hero.held = {"jump": true}
		var up := 0.0
		for j in 90: go(1.0 / 60.0); up = maxf(up, s.hero.pos.y)
		s.hero.held = {}
		expect(up < 0.4, "the handbrake made the player jump %.2f m" % up)
		go(0.6)
		if s.cam.global_position.distance_to(r.left[-1].drawn.origin) > 3.2:
			expect(r.left[-1].mat.get_shader_parameter("shown") > 0.99, "the car left is drawn %.2f of the way" % r.left[-1].mat.get_shader_parameter("shown"))
	# in and out beside other cars: the eye glides, it does not jump
	s.set_walking(false)
	r.forget()
	var most := 0.0
	for e in all.slice(40, 66):
		walk_to(e[1], 1.0 if randf() < 0.5 else -1.0)
		go(0.4)
		if r.near.is_empty(): continue
		s.walk_ride()
		var was: Vector3 = s.cam.global_position
		for i in 300:
			if r.state == r.DRIVE and r._glide >= 1.0 and r._t > 1.0: s.walk_ride()
			go(1.0 / 60.0)
			most = maxf(most, s.cam.global_position.distance_to(was))
			was = s.cam.global_position
			if r.state == r.FOOT: break
	expect(most < 0.6, "the eye jumped %.2f m in a frame getting in or out" % most)
	# somewhere else in town and back: what stood round the car left goes with it when it is driven off
	s.set_walking(false)
	r.forget()
	for e in all.slice(70, 80):
		walk_to(e[1], 1.0)
		if get_in(): break
	go(0.3); s.walk_ride(); go(2.0)
	var spot: Vector2 = r.left[-1].body.middle()
	for i in 2: walk_to(r.left[-1].drawn, [-1.0, 1.0][i]); go(0.2)
	expect(get_in(), "got in again after walking elsewhere")
	go(0.2)
	expect(s.hero._props_near(Vector3(spot.x, 0, spot.y), 1.5).filter(func(c): return c.size() == 5 and absf(c[1] - r.car.k["wide"] * 0.5) < 0.01).is_empty(), "something unseen still stands where the car stood")
	# a building goes up on the lot the car stands on
	var tried := 0
	for p in s.C["parcels"]:
		if tried >= 6: break
		var b := str(p["bbl"])
		if not s.world.lot_ring.has(b) or s.world.lot_ring[b].size() < 3 or s.world._area(s.world.lot_ring[b]) < 250.0: continue
		var mid := Vector2.ZERO
		for q in s.world.lot_ring[b]: mid += q / s.world.lot_ring[b].size()
		var at := Vector2(mid.x, -mid.y)
		if inside_building(at) or not r.walls.room(at, 3.0): continue
		tried += 1
		r.car.body.place(at, 0.0)
		r.walls.want(at, 60.0); r.walls.work(0); r._gather(true)
		go(0.5)
		s._on_ipc_msg("", {"t": "dyn", "items": [{"bbl": b, "cls": "residential", "floors": 4, "h": 14.0, "year": 2027, "cons": true, "prog": 0.3, "cov": 0.7}], "of": "odd"})
		var put: int = r.rescued
		go(2.0, {"gas": 1})
		expect(not inside_building(r.car.body.middle()), "shut up in a new building")
		expect(r.rescued - put <= 2, "put back %d times from a new building" % (r.rescued - put))
	# a month on a building site: the crane at the kerb and the trucks are solid, and what has gone is not
	var items := []
	for p in s.C["parcels"]:
		var b := str(p["bbl"])
		if items.size() < 40 and s.world.lot_ring.has(b) and s.world.lot_ring[b].size() > 2 and s.world._area(s.world.lot_ring[b]) > 180.0:
			items.append({"bbl": b, "cls": "residential", "floors": 4, "h": 14.0, "year": 2027, "cons": true, "prog": 0.05, "cov": 0.7})
	var loose := 0
	var there := 0
	for prog in [0.05, 0.3]:
		for it in items: it["prog"] = prog
		s._on_ipc_msg("", {"t": "dyn", "items": items, "of": "odd"})
		for it in items: s.world._build_cell(s.world.SITE + it["bbl"])
		r.walls.want(Vector2.ZERO, 3000.0); r.walls.work(0)
		for b in s.world.sites.jobs:
			var j: Dictionary = s.world.sites.jobs[b]
			var spots := []
			for it in j.list:
				if it[1].origin.y < 0.16 and Walls.FEET.has("site/" + str(it[0])): spots.append(Vector2(it[1].origin.x, it[1].origin.z))
			if j.get("kind", "") == "truck" and j.has("at"): spots.append(Vector2(j.at.x, -j.at.y))
			for q in spots:
				there += 1
				if r.walls.near(q, 0.2, 0.3, 2.0).is_empty(): loose += 1
	expect(there > 40 and loose == 0, "%d of %d things at building sites can be driven through" % [loose, there])
	# the same town sent again while the player drives: no error, nothing twice, and the car can be got into again
	var home: Vector3 = r.car.home[4].origin
	await s._apply_city(JSON.parse_string(FileAccess.get_file_as_string(payload)))
	s.life.process_mode = Node.PROCESS_MODE_DISABLED
	s.life.flow._work(true)
	go(0.5)
	expect(r.left.size() == 1, "%d cars after the town was built again" % r.left.size())
	expect(s.world.streets.cars_near(Vector2(home.x, home.z), 0.5).is_empty(), "the car driven is parked at home as well")
	if not r.left.is_empty():
		walk_to(r.left[-1].drawn, 1.0)
		expect(get_in(), "got in again once the town was built again")
		go(1.0, {"gas": 1})
	s.set_walking(false)
	print("ODD the eye moved %.2f m in a frame at most getting in and out; %d things at building sites; %d buildings went up round the car, put back %d times" % [most, there, tried, r.rescued])


# ------------------------------------------------------------------ ten minutes of anything

# a place on the street's lanes a little ahead of the car
func ahead(b) -> Array:
	var best := []
	var least := INF
	var reach: float = 9.0 + b.speed() * 0.9
	var want: Vector2 = b.middle() + b.fwd() * reach
	for spot in s.life.flow.lanes_near(Vector2(want.x, -want.y), 14.0):
		var at := Vector2(spot[0].x, -spot[0].y)
		if Vector2(spot[1].x, -spot[1].y).dot(b.fwd()) < 0.2: continue
		if at.distance_to(want) < least: least = at.distance_to(want); best = [at]
	return best

func part_random(minutes: float) -> void:
	walk_to(parked()[11][1], 1.0)
	expect(get_in(), "got in")
	var r = s.ride
	var b = r.car.body
	var t0 := Time.get_ticks_usec()
	var far := 0.0
	var still := 0.0
	var stuck := 0
	var inside := 0
	var wet := 0
	var high := 0.0
	var worst := 0
	var all := PackedInt32Array()
	var keys := {"gas": 1}
	var hold := 0.0
	var was: Vector2 = b.p
	var bad := Vector2.ZERO
	var fast := 0.0
	var resets := 0
	var tries := 0
	var route := []
	for i in int(minutes * 3600.0):
		hold -= 1.0 / 60.0
		if hold <= 0.0:
			hold = randf_range(0.2, 2.2)
			keys = {}
			var d := randf()
			if d < 0.72: keys["gas"] = 1
			elif d < 0.9: keys["brake"] = 1
			if randf() < 0.45: keys[["left", "right"].pick_random()] = 1
			if randf() < 0.07: keys["hand"] = 1
		# every other minute flat out along the streets, as a fast player would, with a wrong turn now and then
		if (i / 3600) % 2 == 1 and hold > 0.3:
			if i % 12 == 0 or route.is_empty(): route = ahead(b)
			keys = {"gas": 1}
			if not route.is_empty():
				var to: Vector2 = route[0] - b.middle()
				var turn := wrapf(atan2(-to.x, -to.y) - b.yaw, -PI, PI)
				if absf(turn) > 0.05: keys["left" if turn > 0.0 else "right"] = 1
				if absf(turn) > 0.3 and b.forward > 13.0: keys.erase("gas"); keys["brake"] = 1
		go(1.0 / 60.0, keys)
		all.append(r.step_us)
		worst = maxi(worst, r.step_us)
		high = maxf(high, absf(b.heave))
		fast = maxf(fast, b.speed())
		if i % 60 == 59:
			far += was.distance_to(b.p)
			was = b.p
			if inside_building(b.middle()): inside += 1; bad = b.middle()
			if not r.walls.land(b.middle()): wet += 1; bad = b.middle()
			# a player who stands against something backs off, one way and the other; only then is it stuck
			if i % 600 == 599:
				var at: Vector2 = b.p
				for turn in [{"brake": 1}, {"brake": 1, "left": 1}, {"gas": 1, "right": 1}, {"brake": 1, "right": 1}, {"gas": 1, "left": 1}, {"gas": 1}]:
					go(1.6, turn)
					still = maxf(still, at.distance_to(b.p))
				if still < 1.0:
					stuck += 1
					print("  stuck at ", b.p, " yaw ", rad_to_deg(b.yaw))
					s.walk_reset()
					go(2.0, {"gas": 1})
					expect(at.distance_to(b.p) > 3.0, "the reset key did not free the car at %s" % at)
				still = 0.0
				if i % 3600 == 3599:
					resets += 1
					on_lane(randi() % 400)
					was = b.p
	# straight at whatever is there, flat out, from eighty places; and straight at the sea
	var sides := []
	for q in r.walls.grid:
		for o in r.walls.grid[q]:
			if o.kind == Walls.EDGE: sides.append(o)
	for i in 160:
		if i < 80:
			on_lane(randi() % 400)
			b.yaw = randf() * TAU
		else:
			if sides.is_empty(): break
			var o = sides.pick_random()
			b.yaw = atan2(o.out[0].x, o.out[0].y) + randf_range(-0.6, 0.6)
			b.p = (o.pts[0] + o.pts[1]) * 0.5 + o.out[0] * 30.0
			if not r.walls.land(b.middle()) or inside_building(b.middle()): continue
			r.walls.want(b.p, 120.0); r.walls.work(0); r._gather(true)
			if not r.walls.room(b.middle(), 2.5): continue
		tries += 1
		var from: Array = [b.p, rad_to_deg(b.yaw)]
		b.v = b.fwd() * 60.0
		for j in 4: b.spin[j] = 60.0 / 0.33
		for j in 150:
			go(1.0 / 60.0, {"gas": 1})
			if inside_building(b.middle()): inside += 1; bad = b.middle(); print("  into a building from ", from, " after ", j); break
			if not r.walls.land(b.middle()): wet += 1; bad = b.middle(); break
	all.sort()
	print("RANDOM %d runs at 216 km/h into whatever is there or the sea" % tries)
	print("RANDOM %.0f minutes, %.1f km, top %.0f km/h, %d knocks (hardest %.0f m/s), stuck %d, in a wall %d, off the land %d, put back %d, highest %.2f m; %d us a frame in the middle, %d at 99%%, %d at most; %.0f s" % [
		minutes, far / 1000.0, fast * 3.6, r.knocks, r.hardest, stuck, inside, wet, r.rescued, high, all[all.size() / 2], all[all.size() * 99 / 100], worst, (Time.get_ticks_usec() - t0) / 1e6])
	expect(inside == 0, "in a building at %s" % bad)
	expect(wet == 0, "off the land at %s" % bad)
	expect(stuck == 0, "stuck %d times" % stuck)
	expect(r.rescued == 0, "had to be put back %d times" % r.rescued)
	expect(high < 0.5, "the body rose %.2f m" % high)
	expect(far > minutes * 150.0, "went only %.0f m" % far)
	s.set_walking(false)

# ------------------------------------------------------------------ the traffic and the people

const CLOCK := preload("res://city_clock.gd")

# as go, with the traffic, the people and their clock moved on too, in the order the game does it
func live_go(secs: float, keys := {}, dt := 1.0 / 60.0) -> void:
	s.ride.held = keys
	for i in int(round(secs / dt)):
		CLOCK.t += dt
		s._walk_step(dt)
		s.life._frame_work(dt)
		s.life.flow._frame_work(dt)
		s.life.people._frame_work(dt)
		if each.is_valid(): each.call()

var each := Callable()

func begin_traffic() -> void:
	for n in root.get_children():
		if n.get_script() == CLOCK: n.process_mode = Node.PROCESS_MODE_DISABLED
	CLOCK.t = 1000.0

# the corners of a box in the traffic's frame, pulled in by `slack`
static func corners_of(p: Vector2, f: Vector2, hl: float, hw: float, slack: float) -> PackedVector2Array:
	var a := f * (hl - slack); var b := Vector2(-f.y, f.x) * (hw - slack)
	return PackedVector2Array([p + a + b, p + a - b, p - a - b, p - a + b])

static func meets(a: PackedVector2Array, b: PackedVector2Array) -> bool:
	return not Geometry2D.intersect_polygons(a, b).is_empty()

func mine(slack: float) -> PackedVector2Array:
	var c = s.ride.car if s.ride.car != null else s.ride.left[-1]
	var m: Vector2 = c.body.middle(); var f: Vector2 = c.body.fwd()
	return corners_of(Vector2(m.x, -m.y), Vector2(f.x, -f.y), c.k["long"] * 0.5, c.k["wide"] * 0.5, slack)

# the cars of the traffic that stand in `box` or in each other, near the eye: [in the box, pairs]
func clashes(box: PackedVector2Array, pairs := false) -> Array:
	var fl = s.life.flow
	var all := []
	var inside := []
	for c in fl.in_pool:
		if fl.car_state[c] <= 0: continue
		var q: Array = fl.place(c)
		if (q[0] as Vector2).distance_to(box[0]) > (90.0 if pairs else 20.0): continue
		var m: int = fl._kind(c)
		var k := corners_of(q[0], q[1], fl.HALF[m], fl.WIDE[m], 0.12)
		if meets(k, box): inside.append(c)
		all.append([c, k, q[0]])
	var two := []
	if pairs:
		for i in all.size():
			for j in range(i + 1, all.size()):
				if (fl.live.on.has(all[i][0]) or fl.live.on.has(all[j][0])) and all[i][2].distance_to(all[j][2]) < 12.0 and meets(all[i][1], all[j][1]): two.append([all[i][0], all[j][0]])
	return [inside, two]

func part_traffic(minutes: float) -> void:
	begin_traffic()
	var fl = s.life.flow
	walk_to(parked()[3][1], 1.0)
	live_go(0.5)
	s.walk_ride()
	live_go(4.0)
	expect(s.ride.state == s.ride.DRIVE, "got in")
	var r = s.ride
	var b = r.car.body
	var cost := PackedInt32Array()
	var most := 0
	r.walls.want(b.p, 60.0)
	# it stands on a lane: whoever comes stops, and then goes round it
	var went := {}
	var overlap := 0
	var pair := 0
	var waits := 0
	for spot in 4:
		on_free_lane(spot * 53 + 7)
		for i in 60 * 50:
			live_go(1.0 / 60.0)
			cost.append(fl.live.spent)
			most = maxi(most, fl.live.on.size())
			if i % 6 == 0:
				var bad := clashes(mine(0.12), true)
				overlap += bad[0].size(); pair += bad[1].size()
				if bad[0].size() > 0 and overlap < 6: print("  in the player's car: ", bad[0], " at ", i, " spot ", spot, " hits ", fl.live.hits)
				if bad[1].size() > 0 and pair < 12: print("  in each other: ", bad[1], " at ", i, " spot ", spot, " ", bad[1][0].map(func(c): return [fl.place(c), what(c)]))
			for c in fl.live.on:
				if fl.live.on[c].lat_to != 0.0: went[c] = true
				if fl.live.on[c].still > 1.0: waits += 1
		print("TRAFFIC spot %d: %d off the clock, %d went round so far, %d waiting frames; %s" % [spot, fl.live.on.size(), went.size(), waits, fl.live.on.values().slice(0, 6).map(func(l): return what(l.c))], "\n   ", fl.live.why)
	cost.sort()
	print("TRAFFIC standing on a lane for 5 minutes: %d cars went round, %d frames with one in the player's car, %d with two in each other, %d ran into it, %d off the clock at most; %d us a frame in the middle, %d at most" % [went.size(), overlap, pair, fl.live.hits, most, cost[cost.size() / 2], cost[-1]])
	expect(overlap == 0, "the traffic drives through the player's car %d times" % overlap)
	expect(went.size() > 0, "nobody went round the car")
	expect(fl.live.hits == 0, "%d ran into the car that stood there" % fl.live.hits)
	# and through it, now as a driver would, now flat out
	var crowd = s.life.people
	overlap = 0; pair = 0; most = 0
	cost = PackedInt32Array()
	var work := PackedInt32Array()
	var inside := 0
	var route := []
	var far := 0.0
	var keys := {}
	var fast := 0.0
	for i in int(minf(minutes, 5.0) * 3600.0):
		if i % 1800 == 0:
			on_free_lane(randi() % 400)
			b.v = Vector2.ZERO
			for j in crowd.live: if b_has(j, 0.5): crowd._spawn(j)
		if i % 6 == 0 or route.is_empty(): route = ahead(b)
		var calm := (i / 900) % 2 == 0
		keys = {"gas": 1}
		if calm and b.forward > 11.0: keys.erase("gas")
		if not route.is_empty():
			var to: Vector2 = route[0] - b.middle()
			var turn := wrapf(atan2(-to.x, -to.y) - b.yaw, -PI, PI)
			if absf(turn) > 0.05: keys["left" if turn > 0.0 else "right"] = 1
			if absf(turn) > 0.3 and b.forward > 9.0: keys.erase("gas"); keys["brake"] = 1
		if (i / 240) % 5 == 4: keys = {"brake": 1}          # (and back out of whatever it is in)
		live_go(1.0 / 60.0, keys)
		far += b.speed() / 60.0
		fast = maxf(fast, b.speed())
		cost.append(fl.live.spent); work.append(fl.live.spent + crowd.spent + r.step_us)
		most = maxi(most, fl.live.on.size())
		if i % 3 == 0:
			var bad := clashes(mine(0.12), true)
			overlap += bad[0].size(); pair += bad[1].size()
			if bad[0].size() > 0 and overlap < 9: print("  in the player's car: ", bad[0].map(what), " at ", i, " going ", b.v)
			if bad[1].size() > 0 and pair < 9: print("  in each other: ", bad[1][0].map(what), " at ", i)
			for j in crowd.live + 0:
				if not b_has(j, -0.05): continue
				inside += 1
				if inside < 9: print("  the person in the car: ", j, " mode ", crowd.p_mode[j], " leaps ", crowd.leaps.has(j), " legs ", crowd.legs.has(j), " at ", crowd.p_at[j], " going ", b.v, " frame ", i)
	cost.sort(); work.sort()
	print("TRAFFIC %.1f km among it, top %.0f km/h: %d shoved, %d frames with one in the player's car, %d with two in each other, %d with a person in it, %d leapt; %d off the clock at most; %d us a frame in the middle for the traffic, %d at 99%%; %d with the people and the car, %d at 99%%, %d at most" % [
		far / 1000.0, fast * 3.6, fl.live.hits, overlap, pair, inside, crowd.leapt, most, cost[cost.size() / 2], cost[cost.size() * 99 / 100], work[work.size() / 2], work[work.size() * 99 / 100], work[-1]])
	expect(overlap == 0, "cars stand in the player's car, %d times" % overlap)
	expect(pair == 0, "two cars stand in each other, %d times" % pair)
	expect(inside == 0, "people in the player's car, %d times" % inside)
	expect(fl.live.hits > 3, "nothing was shoved")
	# he gets out and goes: all of it is the clock's again
	s.walk_ride()
	live_go(3.0)
	expect(r.state == r.FOOT, "got out")
	s.set_walking(true, {"at": Vector2(b.p.x + 400.0, b.p.y + 300.0), "yaw": 0.0})
	live_go(30.0)
	print("TRAFFIC gone: %d still off the clock, %d of them taken; on foot %d us a frame" % [fl.live.on.size(), fl.live.taken.size(), fl.live.spent])
	expect(fl.live.on.size() <= 2, "%d cars did not find back: %s" % [fl.live.on.size(), fl.live.on.values().slice(0, 4).map(func(l): return what(l.c))])

# The player's car stands across the busiest streets there are, and he looks at those who wait for it
func part_jam() -> void:
	begin_traffic()
	var fl = s.life.flow
	walk_to(parked()[3][1], 1.0)
	live_go(0.5)
	s.walk_ride()
	live_go(4.0)
	expect(s.ride.state == s.ride.DRIVE, "got in")
	var b = s.ride.car.body
	var cells: Array = fl.near_rows.keys()
	cells.sort_custom(func(p, q): return fl.near_rows[p].size() > fl.near_rows[q].size())
	var spots := []
	for c: Vector2i in cells:
		var p: Vector2 = (Vector2(c) + Vector2(0.5, 0.5)) * fl.NEAR_CELL
		if spots.any(func(q): return q.distance_to(p) < 300.0) or fl.lanes_near(p, 30.0).is_empty(): continue
		spots.append(p)
		if spots.size() == 2: break
	var cost := PackedInt32Array()
	var most := 0
	var pair := 0; var inside := 0; var gone := 0; var blinks := 0
	var near_was := {}; var lit := {}; var flips := {}; var backs := {}; var back := {}
	var went := {}
	for spot: Vector2 in spots:
		var lanes: Array = fl.lanes_near(spot, 30.0)
		for try in lanes.size() * 20:
			var l: Array = lanes[try % lanes.size()]
			if try % lanes.size() == 0: b.place(Vector2(spot.x, -spot.y) + Vector2(0, 60.0), 0.0); live_go(0.5)
			b.place(Vector2(l[0].x, -l[0].y), atan2(-l[1].x, l[1].y) + (0.0 if spot == spots[0] else 1.2))
			if fl.live.free_at(b.middle(), 8.0): break
		s.ride.walls.want(b.p, 150.0); s.ride.walls.work(0)
		s.ride._gather(true)
		near_was.clear()
		for i in 30 * 240:
			s.yaw = b.yaw + PI + 0.4 * sin(i / 200.0)
			live_go(1.0 / 30.0, {}, 1.0 / 30.0)
			cost.append(fl.live.spent)
			most = maxi(most, fl.live.on.size())
			# nobody near is ever left out of what is drawn
			var near := {}
			for c in fl.in_pool: if fl.in_pool[c] < 150.0 and fl.car_state[c] > 0: near[c] = true
			for c in near_was: if not near.has(c) and not fl.in_pool.has(c) and fl.car_state[c] > 0 and (fl.place(c)[0] as Vector2).distance_to(Vector2(fl.eye.x, -fl.eye.z)) < 150.0: gone += 1
			near_was = near
			for c in fl.live.on:
				var l = fl.live.on[c]
				if l.lat_to != 0.0: went[c] = true
				var on: bool = l.t < l.lit
				if lit.get(c, on) != on:
					# (on and off and on again within a second)
					var h: Array = flips.get(c, [-99, -99, -99])
					if i - h[0] < 30: blinks += 1
					flips[c] = [h[1], h[2], i]
				lit[c] = on
				if l.rev > 0.0 and not back.get(c, false): backs[c] = backs.get(c, 0) + 1
				back[c] = l.rev > 0.0
			if i % 6 == 0:
				var bad := clashes(mine(0.12), true)
				if i < 30: bad[0] = []          # (it was set down there, and one may have been on its way)
				inside += bad[0].size(); pair += bad[1].size()
				if bad[1].size() > 0 and pair < 12: print("  in each other: ", bad[1][0].map(what), " at ", i)
				if bad[0].size() > 0 and inside < 6: print("  in the player's car: ", bad[0].map(what), " at ", i)
		print("JAM at %s: %d off the clock, %d went round so far; %s" % [spot, fl.live.on.size(), went.size(), fl.live.on.values().slice(0, 9).map(func(l): return what(l.c))])
	cost.sort()
	var often: int = backs.values().max() if not backs.is_empty() else 0
	print("JAM 8 minutes: %d off the clock at most, %d went round, %d in the player's car, %d pairs in each other, %d not drawn, %d blinks of a brake light, one backed up %d times; %d us a frame in the middle, %d at 99%%" % [most, went.size(), inside, pair, gone, blinks, often, cost[cost.size() / 2], cost[cost.size() * 99 / 100]])
	expect(inside == 0, "the traffic drives through the player's car %d times" % inside)
	expect(pair == 0, "two cars stand in each other, %d times" % pair)
	expect(gone == 0, "%d cars near the eye were not drawn" % gone)
	expect(blinks < 5, "brake lights flicker, %d times" % blinks)
	expect(often < 4, "one backed up %d times" % often)

func what(c: int) -> String:
	var l = s.life.flow.live.on.get(c)
	if l == null: return "%d clock" % c
	return "%d %s v %.1f late %.1f gap %.1f still %.0f lat %.1f to %.1f yaw %.1f%s%s%s" % [c, s.life.flow.MODELS[l.m].substr(4), l.v, l.late, l.gap, l.still, l.lat, l.lat_to, l.yaw, " stuck" if l.stuck else "", " dazed" if l.dazed > 0.0 else "", " rev" if l.rev > 0.0 else ""]

# each kind once, out of the traffic: stopped, got into, driven, turned, braked, got out of
func part_types() -> void:
	begin_traffic()
	var fl = s.life.flow
	s.set_walking(true, {"at": Vector2.ZERO, "yaw": 0.0})
	var r = s.ride
	fl.set_sites(range(40).map(func(_i): return Vector2.ZERO))      # (job sites have mixers come and go)
	live_go(1.0)
	for i in 2000: fl._settle()
	var all := range(fl.car_state.size())
	all.shuffle()
	for m in Kinds.KINDS:
		var done := false
		var tries := 0
		var there: int = all.reduce(func(n, c): return n + int(fl.car_state[c] > 0 and fl.MODELS[fl._kind(c)] == m), 0)
		for c in all:
			if done or tries > 60: break
			if fl.car_state[c] <= 0 or fl.MODELS[fl._kind(c)] != m: continue
			# at the kerb, a little way ahead of it
			var q: Array = fl.place(c)
			if q[2] < 2.0: continue
			var d: Vector2 = Vector2(q[1].x, -q[1].y)
			var at: Vector2 = Vector2(q[0].x, -q[0].y) + d * (6.0 + q[2] * 2.0) + Vector2(-d.y, d.x) * (float(Kinds.of(m)["wide"]) * 0.5 + 1.2)
			s.set_walking(true, {"at": at, "yaw": atan2(-d.x, -d.y) + PI})
			s.hero.pos = Vector3(at.x, 0.1, at.y); s.hero.state = s.hero.GROUND
			r.walls.want(at, 60.0); r.walls.work(0)
			if not r.walls.room(at, 0.3): continue
			tries += 1
			var t := 0.0
			while t < 8.0 and r.near.get("flow", -1) != c:
				var to: Vector2 = Vector2(fl.place(c)[0].x, -fl.place(c)[0].y) - Vector2(s.hero.pos.x, s.hero.pos.z)
				s.yaw = atan2(-to.x, -to.y)
				live_go(0.05); t += 0.05
			if r.near.get("flow", -1) != c: continue
			s.walk_ride()
			t = 0.0
			while t < 14.0 and r.state != r.DRIVE and r.state != r.FOOT: live_go(0.1); t += 0.1
			if r.state != r.DRIVE: continue
			done = true
			expect(r.car.model == m and drawn_flow(c) == 0, "%s: another car than the one stopped, or it twice" % m)
			r.eye.first = true
			live_go(1.0)
			var eye: Vector3 = r.car.drawn.affine_inverse() * s.cam.global_position
			expect(eye.distance_to(r.car.k["seat"]) < 0.3, "%s: the driver's eyes are %.1f m from the seat" % [m, eye.distance_to(r.car.k["seat"])])
			r.eye.first = false
			var from: Vector2 = r.car.body.p
			live_go(4.0, {"gas": 1})      # (off through the town as it comes)
			var far: float = r.car.body.p.distance_to(from)
			# on an open road; another where somebody drove into it
			var fast := 0.0
			for k in 8:
				expect(on_open_road(k * 40, 60.0), "%s: no open road" % m)
				r.hardest = 0.0
				live_go(3.0, {"gas": 1})
				fast = r.car.body.speed()
				live_go(0.8, {"brake": 1})
				if r.hardest < 0.5: break
			expect(fast > 4.0 and r.car.body.speed() < fast - 2.5 and r.hardest < 0.5, "%s: %.1f m/s, braked to %.1f (hit %.1f)" % [m, fast, r.car.body.speed(), r.hardest])
			expect(on_open_road(0, 30.0), "%s: no open road" % m)
			var yaw: float = r.car.body.yaw
			live_go(1.2, {"gas": 1, "left": 1})
			expect(wrapf(r.car.body.yaw - yaw, -PI, PI) > 0.03, "%s does not turn" % m)
			live_go(3.0)
			s.walk_ride()
			t = 0.0
			while t < 12.0 and r.state != r.FOOT: live_go(0.1); t += 0.1
			var me := Vector2(s.hero.pos.x, s.hero.pos.z)
			expect(r.state == r.FOOT and not r.left.is_empty() and r.left[-1].model == m, "%s: got out of it" % m)
			expect(r.walls.room(me, 0.25) and not inside_building(me) and not r._in_box(me, r.left[-1], 0.2), "%s: got out into something at %s" % [m, me])
			print("TYPES %-9s stopped and taken, %.1f m in 4 s, out beside it" % [m, far])
		if not done and there < 20: print("TYPES %-9s only %d of them drive in this town, and none could be taken" % [m, there])
		else: expect(done, "no %s could be taken in %d tries" % [m, tries])
	s.set_walking(false)

func part_take(payload: String) -> void:
	begin_traffic()
	var fl = s.life.flow
	var crowd = s.life.people
	s.set_walking(true, {"at": Vector2.ZERO, "yaw": 0.0})
	var r = s.ride
	var took := {}
	var longest := 0.0
	var gone := 0
	var step_in := 0.0
	var waited := 0.0
	var turn_in := 0.0
	var aside := 0.0
	var asides := 0.0
	for go_ in 60:
		if took.size() >= 24: break
		# he stands at the kerb, and a car comes along
		var lanes: Array = fl.lanes_near(Vector2(randf_range(-700, 700), randf_range(-700, 700)), 200.0)
		if lanes.is_empty(): continue
		var spot: Array = lanes.pick_random()
		var d := Vector2(spot[1].x, -spot[1].y)
		var at := Vector2(spot[0].x, -spot[0].y) + Vector2(-d.y, d.x) * 2.3
		s.set_walking(true, {"at": at, "yaw": atan2(-d.x, -d.y) + PI})
		s.hero.pos = Vector3(at.x, 0.1, at.y); s.hero.state = s.hero.GROUND
		r.walls.want(at, 60.0); r.walls.work(0)
		if not r.walls.room(at, 0.3): continue
		live_go(0.2)
		var t := 0.0
		while t < 25.0 and not r.near.has("flow"):
			var p := Vector2(s.hero.pos.x, s.hero.pos.z)
			var best := INF
			for e in fl.live.cars_by(p, 20.0):
				if p.distance_to(e[1]) < best: best = p.distance_to(e[1]); var to: Vector2 = e[1] - p; s.yaw = atan2(-to.x, -to.y) + PI
			live_go(0.05); t += 0.05
		if not r.near.has("flow"): continue
		var c: int = r.near["flow"]
		var model: String = r.near["model"]
		var paint: Color = fl.car_paint[c]
		s.walk_ride()
		var eye: Vector3 = s.cam.global_position
		var back: Vector3 = s.cam.global_basis.z
		t = 0.0
		var out_s := 0.0
		var stop := Vector2.INF
		while t < 14.0 and r.state != r.DRIVE:
			var q: Array = fl.place(c)
			live_go(1.0 / 60.0); t += 1.0 / 60.0
			if r.car != null and stop == Vector2.INF:
				stop = Vector2(q[0].x, -q[0].y)
				waited = maxf(waited, t)
				expect(r.car.body.middle().distance_to(stop) < 0.05, "the car taken stands %.2f m from where it stopped" % r.car.body.middle().distance_to(stop))
				expect(absf(wrapf(atan2(-r.car.body.fwd().x, -r.car.body.fwd().y) - atan2(-q[1].x, q[1].y), -PI, PI)) < 0.01, "it points another way")
				expect(r.car.model == model and r.car.paint == paint, "another car than the one picked")
				expect(fl.car_state[c] <= 0, "the traffic still has it")
				expect(r._driver in crowd.extras, "its driver did not get out")
			if r.state == r.FOOT: break
			if s.cam.global_position.distance_to(eye) > 0.5: print("  the eye moved %.2f m, state %d, %.2f s in it, glide %.2f, clamp %.2f, %s, traffic round it %s" % [s.cam.global_position.distance_to(eye), r.state, r._t, r._glide, r._clamp, what(c), r._sleds.map(func(k): return [k.k.model, snappedf(k.p.distance_to(r.car.body.p), 0.1)])])
			step_in = maxf(step_in, s.cam.global_position.distance_to(eye))
			eye = s.cam.global_position
			if s.cam.global_basis.z.angle_to(back) > deg_to_rad(6.0): print("  the view turned %.1f degrees, state %d, %.2f s in it, glide %.2f" % [rad_to_deg(s.cam.global_basis.z.angle_to(back)), r.state, r._t, r._glide])
			turn_in = maxf(turn_in, s.cam.global_basis.z.angle_to(back))
			back = s.cam.global_basis.z
			if r.car != null:
				var to_car: Vector3 = r.car.drawn.origin - eye
				out_s += 1.0 / 60.0 if absf(Vector2(-back.x, -back.z).angle_to(Vector2(to_car.x, to_car.z))) > deg_to_rad(40.0) else 0.0
		if r.state != r.DRIVE: gone += 1; print("  not taken: state %d after %.1f s, %s" % [r.state, t, what(c)]); continue
		aside = maxf(aside, out_s)
		asides += out_s
		took[model] = took.get(model, 0) + 1
		longest = maxf(longest, t)
		expect(drawn_flow(c) == 0, "the traffic still draws the car taken: %d" % drawn_flow(c))
		live_go(3.0, {"gas": 1})
		live_go(1.0, {"brake": 1})
		expect(drawn_flow(c) == 0 and fl.car_state[c] <= 0, "the traffic has the car back")
		s.walk_ride()
		live_go(3.0)
		expect(r.state == r.FOOT, "got out")
		took[str(c)] = 1
	print("TAKE %s; %d let go; up to %.1f s until it stood, %.1f s until he drove; the eye moved %.2f m in a frame at most and turned %.1f degrees, and lost the car from the picture for %.2f s (%.2f at most); %d left, %d leapt" % [took, gone, waited, longest, step_in, rad_to_deg(turn_in), asides / maxf(1.0, took.size() * 0.5), aside, r.left.size(), crowd.leapt])
	expect(aside < 1.2, "the car was out of the picture for %.2f s" % aside)          # (1.0 where he stood with his back to it)
	expect(turn_in < deg_to_rad(6.0), "the view turned %.1f degrees in a frame" % rad_to_deg(turn_in))
	expect(took.size() >= 20, "only %d taken" % took.size())
	expect(gone <= 2, "%d not taken" % gone)
	# he thinks better of it and runs off: nobody fetches him back, off a roof or through a wall
	var fetched := 0
	var asked := 0
	for go_ in 40:
		if asked >= 8: break
		var lanes: Array = fl.lanes_near(Vector2(randf_range(-700, 700), randf_range(-700, 700)), 200.0)
		if lanes.is_empty(): continue
		var spot: Array = lanes.pick_random()
		var d := Vector2(spot[1].x, -spot[1].y)
		var at := Vector2(spot[0].x, -spot[0].y) + Vector2(-d.y, d.x) * 2.3
		s.set_walking(true, {"at": at, "yaw": atan2(-d.x, -d.y) + PI})
		s.hero.pos = Vector3(at.x, 0.1, at.y); s.hero.state = s.hero.GROUND
		for i in 200:
			if r.near.has("flow"): break
			live_go(0.05)
		if not r.near.has("flow"): continue
		asked += 1
		s.walk_ride()
		s.yaw += PI
		s.hero.held = {"W": true, "sprint": true}
		for i in 60 * 7:
			live_go(1.0 / 60.0)
			if r.state == r.TO_DOOR and (s.hero.pos.y > 1.2 or Vector2(s.hero.pos.x, s.hero.pos.z).distance_to(r.car.body.middle()) > 12.0): fetched += 1; break
			if r.state == r.FOOT: break
		s.hero.held = {}
		if r.state != r.FOOT: s.walk_ride(); live_go(3.0)
	expect(asked >= 4 and fetched == 0, "%d of %d were fetched back from where they had run to" % [fetched, asked])
	# he leaves street view standing in the road: nothing of him stays there
	s.set_walking(true, {"at": Vector2(fl.lanes_near(Vector2.ZERO, 300.0)[0][0].x, -fl.lanes_near(Vector2.ZERO, 300.0)[0][0].y), "yaw": 0.0})
	live_go(1.0)
	s.set_walking(false)
	expect(fl.live.things.size() == r.left.size(), "%d things in the street, %d cars left about" % [fl.live.things.size(), r.left.size()])
	# the town built anew while he looks at the map: the traffic still knows of the cars he left
	await s._apply_city(JSON.parse_string(FileAccess.get_file_as_string(payload)))
	s.life.process_mode = Node.PROCESS_MODE_DISABLED
	fl = s.life.flow
	fl._work(true)
	expect(fl.live.things.size() == r.left.size(), "after the town was built anew the traffic knows of %d of %d cars left about" % [fl.live.things.size(), r.left.size()])
	s.set_walking(true, {"at": Vector2.ZERO, "yaw": 0.0})
	live_go(0.5)
	# the town laid out anew (a month did it): those left about are still out of the traffic, and one still drives
	var out_of: Array = r.left.filter(func(o): return o.flow >= 0).map(func(o): return o.flow)
	await s._apply_city(JSON.parse_string(FileAccess.get_file_as_string(payload)))
	s.life.process_mode = Node.PROCESS_MODE_DISABLED
	fl = s.life.flow; crowd = s.life.people
	fl._work(true)
	live_go(1.0)
	for c in out_of: expect(drawn_flow(c) == 0 and fl.live.taken.has(c), "the traffic has car %d again after the town was built anew" % c)
	expect(r.left.size() == out_of.size(), "%d cars are left about, of %d" % [r.left.size(), out_of.size()])
	# one is given back
	if not r.left.is_empty():
		var c: int = r.left[0].flow
		fl.live.give_back(c)
		for i in 30:                                   # (once he looks the other way)
			if fl.car_state[c] > 0: break
			var at: Vector2 = fl.place(c)[0]
			s.yaw = atan2(-(s.hero.pos.x - at.x), -(s.hero.pos.z + at.y))
			live_go(1.0)
		expect(fl.car_state[c] > 0 and not fl.live.taken.has(c), "the traffic does not get car %d back" % c)
	s.set_walking(false)
	live_go(0.5)
	expect(fl.live.things.is_empty() or r.left.size() > 0, "things are left in the street")
	expect(step_in < 0.5, "the eye jumped %.2f m" % step_in)

# in how many of the traffic's lists is this car drawn?
func drawn_flow(c: int) -> int:
	var fl = s.life.flow
	return int(fl.live.on.has(c)) + int(fl._car_img.get_pixel(c % fl.TEX_W, c / fl.TEX_W).a >= 0.5)

func part_people() -> void:
	begin_traffic()
	var crowd = s.life.people
	walk_to(parked()[3][1], 1.0)
	live_go(0.5)
	s.walk_ride()
	live_go(5.0)
	expect(s.ride.state == s.ride.DRIVE, "got in")
	var b = s.ride.car.body
	var inside := {}
	var near := 0
	var worst := 0
	var all := PackedInt32Array()
	var jumps := 0.0
	var was_leapt := 0
	var was_spawned := 0
	var last := {}
	var back := {}                  # who leapt just now, or walks back
	for run_ in 120:
		if crowd.leapt > 120: break
		# along a pavement, where the people are
		var who := randi() % maxi(1, crowd.live)
		var q: Vector2 = crowd.p_at[who]
		if q.x > 1e5: continue
		var from := Vector2(q.x, -q.y) + Vector2.from_angle(randf() * TAU) * randf_range(12.0, 30.0)
		s.ride.walls.want(from, 80.0); s.ride.walls.work(0)
		if not s.ride.walls.room(from, 2.6) or inside_building(from) or not s.ride.walls.land(from): continue
		var to := Vector2(q.x, -q.y) - from
		b.place(from, atan2(-to.x, -to.y), [6.0, 12.0, 20.0].pick_random())
		s.ride._gather(true)
		# (who stood where it is put down may step aside first)
		live_go(0.0)
		for i in crowd.live: if b_has(i, 0.5): crowd._spawn(i)
		last.clear()
		for i in 60 * 5:
			var keys := {"gas": 1}
			if b.forward < 1.0 and i > 60: break
			var at: Vector2 = crowd.p_at[who]
			var turn := wrapf(atan2(-(at.x - b.p.x), -(-at.y - b.p.y)) - b.yaw, -PI, PI)
			if absf(turn) > 0.06 and absf(turn) < 1.2: keys["left" if turn > 0.0 else "right"] = 1
			live_go(1.0 / 60.0, keys)
			all.append(crowd.spent)
			worst = maxi(worst, all[-1])
			if all[-1] > 3000: print("  the people took ", all[-1], " us, ", crowd.leapt - was_leapt, " leapt, ", crowd.spawned - was_spawned, " new ones")
			was_leapt = crowd.leapt; was_spawned = crowd.spawned
			for p in crowd.live + 0:
				if b_has(p, -0.05):
					inside[p] = inside.get(p, 0) + 1
					if inside[p] == 1 and inside.size() < 12: print("  in the car: ", p, " mode ", crowd.p_mode[p], " leaps ", crowd.leaps.has(p), " at ", crowd.p_at[p], " car ", b.p, " v ", b.v, " run ", run_, " frame ", i)
				if last.has(p):
					var moved: float = last[p].distance_to(crowd.p_at[p])
					if moved < 3.0 and back.get(p, 0.0) > 0.0:
						var own: float = moved - b.v.length() / 60.0            # (the car may take along who is before it)
						jumps = maxf(jumps, own)
						if own > 0.1: print("  a hop of %.2f m, %.2f of it the car's, mode %d, %.2f s after" % [moved, moved - own, crowd.p_mode[p], 5.0 - back[p]])
				if crowd.leaps.has(p): back[p] = 5.0
				elif back.has(p): back[p] -= 1.0 / 60.0
				last[p] = crowd.p_at[p]
				if (crowd.p_at[p] - Vector2(b.p.x, -b.p.y)).length() < 4.0: near += 1
	all.sort()
	print("PEOPLE %d leapt, %d within 4 m (frames), %d were in the car; those who leapt moved %.2f m in a frame at most beyond what the car did; %d of them live; %d us a frame in the middle, %d at most" % [crowd.leapt, near, inside.size(), jumps, crowd.live, all[all.size() / 2], worst])
	expect(jumps < 0.2, "one moved %.2f m in a frame" % jumps)      # (the leap itself: 5.5 m/s, half as fast again at its start, 0.14 a frame)
	expect(crowd.leapt > 20, "only %d leapt" % crowd.leapt)
	expect(inside.is_empty(), "%d people were in the car" % inside.size())

func b_has(i: int, more: float) -> bool:
	var c = s.ride.car
	var q: Vector2 = Vector2(s.life.people.p_at[i].x, -s.life.people.p_at[i].y) - c.body.middle()
	return absf(q.dot(c.body.fwd())) < c.k["long"] * 0.5 + more and absf(q.dot(c.body.right())) < c.k["wide"] * 0.5 + more

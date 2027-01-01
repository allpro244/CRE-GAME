extends SceneTree

# Driving (drive.gd, car_body.gd, car_walls.gd, drive_camera.gd; DRIVING.md):
#   car     each kind stops from 50 km/h, turns and pulls away near its real figures, and no two feel the same
#   walls   nothing is driven through at top speed, whatever the angle; no kerb throws a car up; a parked car gives way to none
#   frames  the same keys give the same path at 30, 60, 97 and 240 frames a second
#   eye     looking straight up never flips, and no wall stands between the eye and the car
#   town    in a real town: the car picked is the one driven, it is never there twice, and getting out is always onto free ground
#   odd     nobody at the wheel, keys pressed too soon, the town built again, a building going up round the car, a month on a building site
#   random  ten minutes of driving at random: no stuck car, none through a wall, no error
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
			if t.get_frame_count() == 0: continue
			var f := t.get_frame_file(0).get_file()
			if f.begins_with("drive") or f.begins_with("car_") or f.begins_with("hero") or f.begins_with("walk_") or f.begins_with("check-drive"):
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
	var arg := {"parts": "car,walls,frames,eye,town,odd,random", "minutes": "10", "seed": "1"}
	var payload: String = (get_script() as Script).resource_path.get_base_dir().path_join("../assets/payload-natural.json")
	for a in OS.get_cmdline_user_args():
		if a.ends_with(".json"): payload = a
		else: arg[a.get_slice("=", 0)] = a.get_slice("=", 1)
	seed(int(arg.seed))
	var parts: PackedStringArray = arg.parts.split(",")
	if "car" in parts: part_car()
	if "walls" in parts: part_walls()
	if "frames" in parts or "eye" in parts or "town" in parts or "random" in parts or "odd" in parts or "where" in parts:
		await start_town(payload)
		if "where" in parts:                       # for tools/steps/drive.mjs
			for e in s.world.streets.cars_near(Vector2.ZERO, 1e5).slice(0, 8):
				print("WHERE CAR=%.2f,%.2f,%.2f  %s" % [e[4].origin.x, -e[4].origin.z, atan2(e[4].basis.x.x, e[4].basis.x.z), e[0]])
		if "town" in parts: part_town()
		if "frames" in parts: part_frames()
		if "eye" in parts: part_eye()
		if "odd" in parts: await part_odd(payload)
		if "random" in parts: part_random(float(arg.minutes))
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
		var k: Dictionary = Kinds.of(Kinds.KINDS.keys()[i % 7])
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
		if key[0] is bool and key[0] != st._cars_in: continue      # (the rows of the look that is not on)
		for l in (st.car_lists[key] if key[0] is bool else st.car_lists[key][1]): lists[l[0]] = l[2]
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
		expect(st._cars_in == look.on, "the other look's cars do not stand")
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
		for i in 60:
			var at: Transform3D = all[(i * 37) % all.size()][1]
			s.ride.car.body.place(Vector2(at.origin.x, at.origin.z) + Vector2.from_angle(randf() * TAU) * randf_range(3.0, 14.0), randf() * TAU)
			s.ride.walls.want(s.ride.car.body.p, 60.0); s.ride.walls.work(0)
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

# ------------------------------------------------------------------ frames

func on_lane(i: int) -> void:
	var lanes: Array = s.life.flow.lanes_near(Vector2(s.ride.car.body.p.x, -s.ride.car.body.p.y), 200.0)
	var spot: Array = lanes[i % lanes.size()]
	var heading := atan2(-spot[1].x, spot[1].y)
	s.ride.car.body.place(Vector2(spot[0].x, -spot[0].y), heading)
	s.ride.walls.want(s.ride.car.body.p, 150.0); s.ride.walls.work(0)
	s.ride._gather(true)
	s.ride.acc = 0.0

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
				print("FRAMES at %d: the largest change of speed between two frames %.2f m/s" % [fps, jump])
				expect(jump < 20.0 / fps + 0.02, "drawn unevenly at %d: %.2f m/s between two frames" % [fps, jump])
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
